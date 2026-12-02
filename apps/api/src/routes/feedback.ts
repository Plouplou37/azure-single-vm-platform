// What the users tell the team about the platform (« Donner mon avis »): an idea, something
// missing, a bug. Any signed-in account sends one (an auditor changes nothing: app.ts refuses it);
// the administrators read them all and mark them handled, the auditors read them. Each one is
// audited in the same transaction, without its text (it stays in its table).
import { Router } from "express";
import { audit } from "../audit.ts";
import type { Db } from "../db.ts";
import { cleanText } from "../requests.ts";
import { actorOf, fail, idOf, ipOf, limit, signedIn, unavailable, userOf } from "./helpers.ts";

export const FEEDBACK_MAX = 5_000;

// The page it was sent from: a path of the site (/conseils/12), without its query, or null
export function pageOf(raw: unknown): string | null {
  if (typeof raw !== "string") return null;
  const path = raw.split(/[?#]/)[0]!;
  return /^\/(?![/\\])[^\s]{0,299}$/.test(path) ? path : null;
}

// POST /api/feedback
export function feedbackRoutes(db: Db | null): Router {
  const router = Router();

  // Per IP: an office behind one address shares the count
  router.post("/", signedIn, limit(30), async (req, res) => {
    if (!db) return unavailable(res);
    const body = cleanText((req.body as Record<string, unknown> | undefined)?.body, FEEDBACK_MAX);
    if (!body) return fail(res, 400, "invalid_feedback");
    const page = pageOf((req.body as Record<string, unknown> | undefined)?.page);

    const id = await db.tx(async (t) => {
      await t.run("INSERT INTO feedback (user_id, page, body) VALUES (?, ?, ?)", [userOf(res)!.id, page, body]);
      const [row] = await t.rows<{ id: number }>("SELECT LAST_INSERT_ID() AS id");
      const newId = Number(row!.id);
      await audit(t, { action: "feedback.sent", actor: actorOf(res), ip: ipOf(req), object: { type: "feedback", id: newId }, detail: { page } });
      return newId;
    });
    res.status(201).json({ id });
  });

  return router;
}

type FeedbackRow = {
  id: number;
  page: string | null;
  body: string;
  created_at: Date | string;
  handled_at: Date | string | null;
  user_id: number;
  user_name: string;
  user_email: string;
  organisation: string | null;
  handler_name: string | null;
  handler_email: string | null;
};

const iso = (value: Date | string | null) => (value === null ? null : value instanceof Date ? value.toISOString() : String(value));

// Under /api/admin, behind adminOnly (app.ts): administrators, and auditors who read
export function feedbackAdminRoutes(db: Db | null): Router {
  const router = Router();

  // Newest first; the browser holds the whole list (search and filter)
  router.get("/feedback", async (_req, res) => {
    if (!db) return unavailable(res);
    const rows = await db.rows<FeedbackRow>(
      `SELECT f.id, f.page, f.body, f.created_at, f.handled_at, f.user_id,
              u.name AS user_name, u.email AS user_email, o.name AS organisation,
              h.name AS handler_name, h.email AS handler_email
         FROM feedback f
         JOIN users u ON u.id = f.user_id
         LEFT JOIN organisations o ON o.id = u.organisation_id
         LEFT JOIN users h ON h.id = f.handled_by
        ORDER BY f.id DESC
        LIMIT 2000`,
    );
    res.json(
      rows.map((r) => ({
        id: Number(r.id),
        page: r.page,
        body: r.body,
        createdAt: iso(r.created_at),
        author: { id: Number(r.user_id), name: r.user_name || r.user_email, organisation: r.organisation },
        handledAt: iso(r.handled_at),
        handledBy: r.handled_at === null ? null : r.handler_name || r.handler_email,
      })),
    );
  });

  // Handled, or to deal with again: frequent and easily undone, so it acts at once
  router.post("/feedback/:id/handled", async (req, res) => {
    if (!db) return unavailable(res);
    const id = idOf(req.params.id);
    if (id === null) return fail(res, 404, "not_found");
    const handled = (req.body as { handled?: unknown } | undefined)?.handled;
    if (typeof handled !== "boolean") return fail(res, 400, "invalid_value");

    const found = await db.tx(async (t) => {
      const [row] = await t.rows<{ handled_at: unknown }>("SELECT handled_at FROM feedback WHERE id = ? FOR UPDATE", [id]);
      if (!row) return false;
      if ((row.handled_at !== null) === handled) return true;
      await t.run(
        handled ? "UPDATE feedback SET handled_at = UTC_TIMESTAMP(), handled_by = ? WHERE id = ?" : "UPDATE feedback SET handled_at = NULL, handled_by = NULL WHERE id = ?",
        handled ? [userOf(res)!.id, id] : [id],
      );
      await audit(t, { action: handled ? "feedback.handled" : "feedback.reopened", actor: actorOf(res), ip: ipOf(req), object: { type: "feedback", id } });
      return true;
    });
    if (!found) return fail(res, 404, "not_found");
    res.status(204).end();
  });

  return router;
}
