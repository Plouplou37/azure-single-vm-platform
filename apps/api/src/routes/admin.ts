// Account management, for platform administrators (auditors read it): list, create (activation link),
// name, new link, organisation, deactivate. Every change is written to the audit trail in the same
// transaction. The e-mail, the account's unique identifier, does not change.
//
// Three types of account (docs/roles-and-rights.md):
// - administrator: runs the platform, sees everything; belongs to no organisation, acts in no fund;
// - auditor: sees everything, changes nothing; belongs to no organisation;
// - user: always in an organisation.
// Nobody changes their own rights: a second administrator does it.
import { Router, type RequestHandler } from "express";
import { createAccount, EMAIL, restartActivation } from "../accounts.ts";
import { audit } from "../audit.ts";
import type { Db } from "../db.ts";
import { sendActivation, type Mailer } from "../mail.ts";
import { endAllAccess } from "./access-periods.ts";
import { actorOf, fail, field, idOf, ipOf, nameOf, recordDenied, unavailable, userOf } from "./helpers.ts";

type Options = { db: Db | null; mailer: Mailer | null; publicUrl: string };

// Checked here, in the API, on every request: hiding the page in the site would not be enough.
// Administrators: everything. Auditors: reading only (app.ts refuses their changes anyway).
// Anyone else: refused, and recorded.
export const adminOnly =
  (db: Db | null): RequestHandler =>
  async (req, res, next) => {
    const user = userOf(res);
    if (!user) return fail(res, 401, "not_signed_in");
    if (user.isAdmin || (user.isAuditor && req.method === "GET")) return next();
    if (db) await recordDenied(db, req, res, { reason: "admin_only" });
    fail(res, 403, "admin_only");
  };

// An organisation id from the body: a number, null (none), or undefined (invalid)
const organisationIdOf = (body: unknown): number | null | undefined => {
  const raw = (body as Record<string, unknown> | undefined)?.organisationId;
  if (raw === null || raw === "" || raw === undefined) return null;
  return idOf(raw) ?? undefined;
};

const ROLES = ["user", "admin", "auditor"] as const;
type AccountRole = (typeof ROLES)[number];

// The type of an account row: administrator, auditor, or user
const roleOfRow = (u: { is_admin: unknown; is_auditor: unknown }): AccountRole => (Number(u.is_admin) ? "admin" : Number(u.is_auditor) ? "auditor" : "user");

export function adminRoutes({ db, mailer, publicUrl }: Options): Router {
  const router = Router();

  const me = (res: Parameters<RequestHandler>[1]) => userOf(res)!.id;

  async function organisationExists(db: Db, id: number | null): Promise<boolean> {
    if (id === null) return true;
    return (await db.rows("SELECT id FROM organisations WHERE id = ?", [id])).length === 1;
  }

  router.get("/users", async (_req, res) => {
    if (!db) return unavailable(res);
    const users = await db.rows<Record<string, unknown>>(
      `SELECT u.id, u.email, u.name, u.is_admin, u.is_auditor, u.can_publish, u.organisation_id, o.name AS organisation,
              u.created_at, u.last_login_at,
              CASE WHEN NOT u.active THEN 'deactivated'
                   WHEN u.password_hash IS NULL OR u.totp_secret IS NULL THEN 'pending'
                   WHEN u.locked_until > UTC_TIMESTAMP() THEN 'locked'
                   ELSE 'active' END AS status
         FROM users u LEFT JOIN organisations o ON o.id = u.organisation_id
        ORDER BY u.active DESC, u.email`,
    );
    res.json(
      users.map((u) => ({
        id: Number(u.id),
        email: u.email,
        name: u.name,
        isAdmin: Boolean(u.is_admin),
        isAuditor: Boolean(u.is_auditor),
        canPublish: Boolean(u.can_publish),
        organisationId: u.organisation_id == null ? null : Number(u.organisation_id),
        organisation: u.organisation ?? null,
        status: u.status,
        createdAt: u.created_at,
        lastLoginAt: u.last_login_at,
      })),
    );
  });

  // A new account: e-mail, type (user, administrator or auditor), optional name. A user: their
  // organisation (required). An administrator or an auditor: none.
  router.post("/users", async (req, res) => {
    if (!db) return unavailable(res);
    const email = field(req.body, "email").trim().toLowerCase();
    const name = field(req.body, "name").trim().slice(0, 200);
    const role = (field(req.body, "role") || "user") as AccountRole;
    const organisationId = organisationIdOf(req.body);
    if (!EMAIL.test(email) || email.length > 254) return fail(res, 400, "invalid_email");
    if (!ROLES.includes(role)) return fail(res, 400, "invalid_role");
    if (role === "user" && organisationId === null) return fail(res, 400, "organisation_required");
    if (role !== "user" && organisationId !== null) return fail(res, 400, "organisation_not_allowed");
    if (organisationId === undefined || !(await organisationExists(db, organisationId))) {
      return fail(res, 400, "invalid_organisation");
    }

    const created = await db.tx(async (t) => {
      const account = await createAccount(t, publicUrl, {
        email,
        name,
        isAdmin: role === "admin",
        isAuditor: role === "auditor",
        organisationId,
      });
      if (!account) return null;
      await audit(t, {
        action: "user.created",
        actor: actorOf(res),
        ip: ipOf(req),
        object: { type: "user", id: account.id },
        detail: { email, name, role, organisationId },
      });
      return account;
    });
    if (!created) return fail(res, 409, "email_taken");
    res.status(201).json({ ...created, emailSent: await sendActivation(mailer, email, created.link) });
  });

  // Rename an account. The name is only a label (two accounts may share one): an administrator
  // renames any account, their own included.
  router.post("/users/:id/name", async (req, res) => {
    if (!db) return unavailable(res);
    const id = idOf(req.params.id);
    if (id === null) return fail(res, 404, "not_found");
    const name = nameOf(req.body);
    if (!name) return fail(res, 400, "invalid_name");

    const found = await db.tx(async (t) => {
      const [user] = await t.rows<{ name: string }>("SELECT name FROM users WHERE id = ? FOR UPDATE", [id]);
      if (!user) return false;
      if (user.name === name) return true;
      await t.run("UPDATE users SET name = ? WHERE id = ?", [name, id]);
      await audit(t, {
        action: "user.renamed",
        actor: actorOf(res),
        ip: ipOf(req),
        object: { type: "user", id },
        detail: { before: user.name, after: name },
      });
      return true;
    });
    if (!found) return fail(res, 404, "not_found");
    res.status(204).end();
  });

  // New activation link: the current password, authenticator and recovery codes stop working
  router.post("/users/:id/activation", async (req, res) => {
    if (!db) return unavailable(res);
    const id = idOf(req.params.id);
    if (id === null) return fail(res, 404, "not_found");
    if (id === me(res)) return fail(res, 400, "not_on_yourself");

    const [user] = await db.rows<{ email: string }>("SELECT email FROM users WHERE id = ? AND active", [id]);
    if (!user) return fail(res, 404, "not_found");

    const link = await db.tx(async (t) => {
      const newLink = await restartActivation(t, publicUrl, id);
      await audit(t, { action: "user.activation_restarted", actor: actorOf(res), ip: ipOf(req), object: { type: "user", id } });
      return newLink;
    });
    res.json({ link, emailSent: await sendActivation(mailer, user.email, link) });
  });

  // Move a user to another organisation (always one: a user is never without). They leave their
  // funds: what they saw came from their former organisation. « Peut publier » goes too: it was
  // given for their place in the former one; an administrator gives it again if needed.
  // An administrator or an auditor belongs to no organisation.
  router.post("/users/:id/organisation", async (req, res) => {
    if (!db) return unavailable(res);
    const id = idOf(req.params.id);
    const organisationId = organisationIdOf(req.body);
    if (id === null) return fail(res, 404, "not_found");
    if (organisationId === null) return fail(res, 400, "organisation_required");
    if (organisationId === undefined || !(await organisationExists(db, organisationId))) {
      return fail(res, 400, "invalid_organisation");
    }

    const result = await db.tx(async (t) => {
      const [before] = await t.rows<{ organisation_id: number | null; is_admin: number; is_auditor: number; can_publish: number }>(
        "SELECT organisation_id, is_admin, is_auditor, can_publish FROM users WHERE id = ? FOR UPDATE",
        [id],
      );
      if (!before) return "not_found";
      if (roleOfRow(before) !== "user") return "organisation_not_allowed";
      const from = before.organisation_id == null ? null : Number(before.organisation_id);
      if (from === organisationId) return "done";
      const publishRemoved = Boolean(Number(before.can_publish));
      await t.run("UPDATE users SET organisation_id = ?, can_publish = FALSE WHERE id = ?", [organisationId, id]);
      const accessesEnded = await endAllAccess(t, id, me(res));
      await audit(t, {
        action: "user.organisation_changed",
        actor: actorOf(res),
        ip: ipOf(req),
        object: { type: "user", id },
        detail: { before: from, after: organisationId, accessesEnded, publishRemoved },
      });
      return "done";
    });
    if (result === "not_found") return fail(res, 404, "not_found");
    if (result === "organisation_not_allowed") return fail(res, 400, "organisation_not_allowed");
    res.status(204).end();
  });

  // Allowed to publish (publications), or not. Who granted it, and when, is in the audit trail.
  // Not on yourself: another administrator gives it.
  router.post("/users/:id/can-publish", async (req, res) => {
    if (!db) return unavailable(res);
    const id = idOf(req.params.id);
    if (id === null) return fail(res, 404, "not_found");
    if (id === me(res)) return fail(res, 400, "not_on_yourself");
    const canPublish = (req.body as { canPublish?: unknown } | undefined)?.canPublish === true;

    const found = await db.tx(async (t) => {
      const [user] = await t.rows<{ can_publish: number }>("SELECT can_publish FROM users WHERE id = ? FOR UPDATE", [id]);
      if (!user) return false;
      if (Boolean(user.can_publish) === canPublish) return true;
      await t.run("UPDATE users SET can_publish = ? WHERE id = ?", [canPublish, id]);
      await audit(t, {
        action: canPublish ? "user.publish_granted" : "user.publish_removed",
        actor: actorOf(res),
        ip: ipOf(req),
        object: { type: "user", id },
      });
      return true;
    });
    if (!found) return fail(res, 404, "not_found");
    res.status(204).end();
  });

  // Deactivate (access removed at once, everything kept) or reactivate. Deactivated, the person has
  // left: signed out now, not at the next page, and off their funds (a lead manager's star goes with
  // them). Reactivated, they follow nothing until someone ticks them again.
  router.post("/users/:id/active", async (req, res) => {
    if (!db) return unavailable(res);
    const id = idOf(req.params.id);
    if (id === null) return fail(res, 404, "not_found");
    if (id === me(res)) return fail(res, 400, "not_on_yourself");

    const active = (req.body as { active?: unknown } | undefined)?.active === true;
    const changed = await db.tx(async (t) => {
      const n = await t.run("UPDATE users SET active = ? WHERE id = ?", [active, id]);
      if (!n) return false;
      let accessesEnded = 0;
      if (!active) {
        await t.run("DELETE FROM sessions WHERE user_id = ?", [id]);
        // Its activation or reset links too: reactivated within their lifetime, an old link would
        // work again. An administrator sends a new one if needed.
        await t.run("UPDATE account_tokens SET used_at = UTC_TIMESTAMP() WHERE user_id = ? AND used_at IS NULL", [id]);
        accessesEnded = await endAllAccess(t, id, me(res));
      }
      await audit(t, {
        action: active ? "user.reactivated" : "user.deactivated",
        actor: actorOf(res),
        ip: ipOf(req),
        object: { type: "user", id },
        detail: active ? undefined : { accessesEnded },
      });
      return true;
    });
    if (!changed) return fail(res, 404, "not_found");
    res.status(204).end();
  });

  return router;
}
