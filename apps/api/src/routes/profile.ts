// The signed-in person's own account page: who they are, and which e-mails they want. Two can be
// turned off: the publication e-mails (the publications stay in their feed) and the e-mails about
// conseils, reminders included (the notifications stay in the bell). The account e-mails
// (activation, new password) are always sent.
import { Router, type Response } from "express";
import { audit } from "../audit.ts";
import type { Db } from "../db.ts";
import { actorOf, fail, ipOf, signedIn, unavailable, userOf } from "./helpers.ts";

// The e-mails one may turn off: the route, the users column that records it (a constant, never
// taken from the request), and the audit actions
const OPTIONAL_EMAILS = [
  { path: "/newsletter", column: "newsletter_opt_out", on: "user.newsletter_subscribed", off: "user.newsletter_unsubscribed" },
  { path: "/request-emails", column: "request_email_opt_out", on: "user.request_emails_subscribed", off: "user.request_emails_unsubscribed" },
] as const;

export function profileRoutes(db: Db | null): Router {
  const router = Router();
  router.use(signedIn);
  const me = (res: Response) => userOf(res)!;

  router.get("/", async (_req, res) => {
    if (!db) return unavailable(res);
    const [row] = await db.rows<{ email: string; name: string; organisation: string | null; newsletter_opt_out: number; request_email_opt_out: number }>(
      `SELECT u.email, u.name, o.name AS organisation, u.newsletter_opt_out, u.request_email_opt_out
         FROM users u LEFT JOIN organisations o ON o.id = u.organisation_id WHERE u.id = ?`,
      [me(res).id],
    );
    if (!row) return fail(res, 404, "not_found");
    res.json({
      email: row.email,
      name: row.name,
      organisation: row.organisation ?? null,
      newsletter: !Number(row.newsletter_opt_out),
      requestEmails: !Number(row.request_email_opt_out),
    });
  });

  // Receive those e-mails, or not
  for (const email of OPTIONAL_EMAILS) {
    router.post(email.path, async (req, res) => {
      if (!db) return unavailable(res);
      const subscribed = (req.body as { subscribed?: unknown } | undefined)?.subscribed;
      if (typeof subscribed !== "boolean") return fail(res, 400, "invalid_value");
      const user = me(res);
      await db.tx(async (t) => {
        const n = await t.run(`UPDATE users SET ${email.column} = ? WHERE id = ? AND ${email.column} = ?`, [!subscribed, user.id, subscribed]);
        if (n) {
          await audit(t, {
            action: subscribed ? email.on : email.off,
            actor: actorOf(res),
            ip: ipOf(req),
            object: { type: "user", id: user.id },
          });
        }
      });
      res.status(204).end();
    });
  }

  return router;
}
