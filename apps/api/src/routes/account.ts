// Account activation (link from the administrator's invitation) and forgotten password.
import { Router } from "express";
import QRCode from "qrcode";
import {
  checkSecondFactor,
  consumeLink,
  createLink,
  findLink,
  recordFailure,
  replaceRecoveryCodes,
  pendingTotpSecret,
} from "../accounts.ts";
import type { Db } from "../db.ts";
import { resetMail, type Mailer } from "../mail.ts";
import { hashPassword, passwordProblem } from "../security/passwords.ts";
import type { SecretBox } from "../security/secretbox.ts";
import { base32, otpauthUri, verifyTotp } from "../security/totp.ts";
import { deleteUserSessions } from "../sessions.ts";
import { fail, field, ipOf, limit, unavailable } from "./helpers.ts";
import { audit } from "../audit.ts";

type Options = { db: Db | null; box: SecretBox; mailer: Mailer | null; publicUrl: string };

export function accountRoutes({ db, box, mailer, publicUrl }: Options): Router {
  const router = Router();
  const attempts = limit(20);

  // --- Activation: the page first shows whose account it is

  router.get("/activation", attempts, async (req, res) => {
    if (!db) return unavailable(res);
    const link = await findLink(db, String(req.query.token ?? ""), "setup");
    if (!link) return fail(res, 404, "invalid_link");
    res.json({ email: link.email, name: link.name });
  });

  // The authenticator secret, shown as a QR code. Kept encrypted on the link until confirmed.
  router.post("/activation/qr", attempts, async (req, res) => {
    if (!db) return unavailable(res);
    const token = field(req.body, "token");
    const link = await findLink(db, token, "setup");
    if (!link) return fail(res, 404, "invalid_link");

    const secret = await pendingTotpSecret(db, box, token, link);
    res.json({
      qr: await QRCode.toDataURL(otpauthUri(secret, link.email), { margin: 1, width: 220 }),
      secret: base32(secret), // for typing by hand when the QR code cannot be scanned
    });
  });

  // Password + first code from the app (proves the QR code was scanned). Returns the recovery codes, once.
  router.post("/activation", attempts, async (req, res) => {
    if (!db) return unavailable(res);
    const token = field(req.body, "token");
    const password = field(req.body, "password");
    const link = await findLink(db, token, "setup");
    if (!link?.pendingTotp) return fail(res, 404, "invalid_link");

    const problem = passwordProblem(password, link.email);
    if (problem) return fail(res, 400, problem);

    const secret = box.open(link.pendingTotp);
    const step = verifyTotp(secret, field(req.body, "code").replace(/\s/g, ""), Date.now(), null);
    if (step === null) return fail(res, 400, "invalid_code");

    const passwordHash = await hashPassword(password);
    const recoveryCodes = await db.tx(async (t) => {
      if (!(await consumeLink(t, token))) return null;
      await t.run(
        `UPDATE users SET password_hash = ?, totp_secret = ?, totp_last_step = ?, failed_logins = 0, locked_until = NULL
          WHERE id = ?`,
        [passwordHash, box.seal(secret), step, link.userId],
      );
      await deleteUserSessions(t, link.userId);
      await audit(t, { action: "user.activated", actor: { id: link.userId, email: link.email }, ip: ipOf(req) });
      return replaceRecoveryCodes(t, box, link.userId);
    });
    if (!recoveryCodes) return fail(res, 404, "invalid_link");
    res.json({ recoveryCodes });
  });

  // --- Forgotten password: same answer whether the address exists or not, and at once: the work
  // for an existing account (link, e-mail through Graph, which takes time and may fail) comes after
  // the answer, so neither its time nor its status tells whether the address has an account

  router.post("/forgot", limit(5), async (req, res) => {
    if (!db) return unavailable(res);
    const email = field(req.body, "email").trim().toLowerCase();
    res.status(204).end();
    if (!email) return;
    try {
      const [user] = await db.rows<{ id: number; email: string }>(
        "SELECT id, email FROM users WHERE email = ? AND active AND password_hash IS NOT NULL AND totp_secret IS NOT NULL",
        [email],
      );
      if (!user) return;
      // The link goes to the account's own address, never to the one typed: the comparison ignores
      // case and accents (utf8mb4_0900_ai_ci), so a typed "düpont" finds the account "dupont"
      const to = String(user.email);
      await audit(db, { action: "user.password_reset_requested", actor: { id: Number(user.id), email: to }, ip: ipOf(req) });
      const link = `${publicUrl}/reinitialisation?token=${await createLink(db, Number(user.id), "reset")}`;
      if (mailer) await mailer(resetMail(to, link));
      else console.error(`Password reset requested for ${to}, but e-mail sending is not configured`);
    } catch (err) {
      console.error("Password reset e-mail not sent:", err);
    }
  });

  router.get("/reset", attempts, async (req, res) => {
    if (!db) return unavailable(res);
    const link = await findLink(db, String(req.query.token ?? ""), "reset");
    if (!link) return fail(res, 404, "invalid_link");
    res.json({ email: link.email });
  });

  // New password: the link (proves access to the mailbox) AND a code (proves the phone or a recovery code)
  router.post("/reset", attempts, async (req, res) => {
    if (!db) return unavailable(res);
    const token = field(req.body, "token");
    const password = field(req.body, "password");
    const link = await findLink(db, token, "reset");
    if (!link || link.locked) return fail(res, 404, "invalid_link");

    const problem = passwordProblem(password, link.email);
    if (problem) return fail(res, 400, problem);

    if (!(await checkSecondFactor(db, box, link.userId, field(req.body, "code")))) {
      await recordFailure(db, link.userId);
      return fail(res, 400, "invalid_code");
    }

    const passwordHash = await hashPassword(password);
    const done = await db.tx(async (t) => {
      if (!(await consumeLink(t, token))) return false;
      await t.run("UPDATE users SET password_hash = ?, failed_logins = 0, locked_until = NULL WHERE id = ?", [
        passwordHash,
        link.userId,
      ]);
      await deleteUserSessions(t, link.userId); // signed out everywhere
      await audit(t, { action: "user.password_reset", actor: { id: link.userId, email: link.email }, ip: ipOf(req) });
      return true;
    });
    if (!done) return fail(res, 404, "invalid_link");
    res.status(204).end();
  });

  return router;
}
