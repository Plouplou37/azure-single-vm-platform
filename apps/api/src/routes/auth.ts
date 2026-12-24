// Sign-in in two steps: e-mail and password, then the code from the authenticator app
// (or a recovery code). Sign-out.
import { Router } from "express";
import { checkSecondFactor, recordFailure, recordSignIn } from "../accounts.ts";
import { cookieOptions, readCookie } from "../cookies.ts";
import type { Db } from "../db.ts";
import { dummyHash, verifyPassword } from "../security/passwords.ts";
import type { SecretBox } from "../security/secretbox.ts";
import {
  createSession,
  deleteSession,
  findCodeSession,
  recordWrongCode,
  SESSION_COOKIE,
} from "../sessions.ts";
import { actorOf, field, ipOf, limit, unavailable, userOf } from "./helpers.ts";
import { actorById, audit } from "../audit.ts";

export function authRoutes(db: Db | null, box: SecretBox): Router {
  const router = Router();
  const attempts = limit(20);

  // Step 1. One answer for every failure (unknown e-mail, wrong password, account not activated,
  // deactivated or locked): the page never reveals whether an address has an account.
  router.post("/login", attempts, async (req, res) => {
    if (!db) return unavailable(res);
    const email = field(req.body, "email").trim().toLowerCase();
    const password = field(req.body, "password");

    const [user] = email
      ? await db.rows<{ id: number; password_hash: string | null; active: number; has_totp: number; locked: number }>(
          // An account of a deactivated organisation counts as deactivated
          `SELECT u.id, u.password_hash, u.active AND COALESCE(o.active, TRUE) AS active,
                  u.totp_secret IS NOT NULL AS has_totp, COALESCE(u.locked_until > UTC_TIMESTAMP(), 0) AS locked
             FROM users u LEFT JOIN organisations o ON o.id = u.organisation_id
            WHERE u.email = ?`,
          [email],
        )
      : [];
    // Always one scrypt computation, account or not: same response time
    const passwordOk = await verifyPassword(password, user?.password_hash ?? (await dummyHash()));

    if (!user || !passwordOk || !user.active || !user.has_totp || user.locked) {
      if (user && !passwordOk) await recordFailure(db, Number(user.id));
      // The typed address is recorded only when it is an account's: someone who typed their
      // password in the e-mail field must not find it in the audit trail
      await audit(db, {
        action: "auth.sign_in_failed",
        outcome: "failed",
        actor: user ? { id: Number(user.id), email } : null,
        ip: ipOf(req),
        detail: { reason: !user ? "unknown_email" : !passwordOk ? "wrong_password" : !user.active ? "deactivated" : user.locked ? "locked" : "not_activated" },
      });
      res.status(401).json({ error: "invalid_credentials" });
      return;
    }

    res.cookie(SESSION_COOKIE, await createSession(db, Number(user.id), "code"), cookieOptions);
    res.json({ next: "code" });
  });

  // Step 2. The code; on success a new session value replaces the step-1 one.
  router.post("/code", attempts, async (req, res) => {
    if (!db) return unavailable(res);
    const token = readCookie(req, SESSION_COOKIE);
    const userId = token ? await findCodeSession(db, token) : null;
    if (!token || !userId) {
      res.status(401).json({ error: "sign_in_again" });
      return;
    }

    if (!(await checkSecondFactor(db, box, userId, field(req.body, "code")))) {
      await recordFailure(db, userId);
      const canRetry = await recordWrongCode(db, token);
      await audit(db, { action: "auth.code_failed", outcome: "failed", actor: await actorById(db, userId), ip: ipOf(req) });
      res.status(401).json({ error: canRetry ? "invalid_code" : "sign_in_again" });
      return;
    }

    await deleteSession(db, token);
    await recordSignIn(db, userId);
    await audit(db, { action: "auth.sign_in", actor: await actorById(db, userId), ip: ipOf(req) });
    res.cookie(SESSION_COOKIE, await createSession(db, userId, "full"), cookieOptions); // no expiry: gone with the browser
    res.json({ ok: true });
  });

  // POST only (a link or an image on another site cannot sign anyone out); Origin checked in app.ts
  router.post("/logout", async (req, res) => {
    const token = readCookie(req, SESSION_COOKIE);
    if (token && db) {
      await deleteSession(db, token);
      if (userOf(res)) await audit(db, { action: "auth.sign_out", actor: actorOf(res), ip: ipOf(req) });
    }
    res.clearCookie(SESSION_COOKIE, cookieOptions);
    res.redirect(303, "/");
  });

  return router;
}
