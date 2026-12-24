// The signed-in user's notifications, one entry per request: what is new on it since they last
// looked ("5 nouvelles réponses · prise en charge"), not one line per event. The bell counts the
// requests with something unread. Same visibility rule as everything else: a notification about a
// conseil the person no longer sees (none of its funds) is neither shown nor counted.
// Opening a request (GET /api/requests/:id) marks its notifications read as well.
import { Router, type Response } from "express";
import { visibleRequests } from "../access.ts";
import type { Db } from "../db.ts";
import type { Hub } from "../live.ts";
import type { SessionUser } from "../sessions.ts";
import { iso } from "../values.ts";
import { fail, idOf, signedIn, unavailable, userOf } from "./helpers.ts";

const PAGE = 30;

// The event types counted separately in an entry's summary (new ones at the end)
export const SUMMARY_TYPES = [
  "request.created",
  "request.message_added",
  "request.taken",
  "request.status_changed",
  "request.closed",
  "request.reminder",
  "request.note_added",
  "request.reopened",
  "request.amended",
  "request.close_proposed",
  "request.close_contested",
];

// The notifications of a user, joined to their event, on the conseils they see now
function base(user: SessionUser) {
  const visible = visibleRequests(user, "vr");
  return {
    from: `FROM notifications n JOIN events e ON e.id = n.event_id JOIN requests vr ON vr.id = e.request_id WHERE n.user_id = ? AND ${visible.sql}`,
    params: [user.id, ...visible.params],
  };
}


// Marks read the user's notifications about one request; true when there were some
export async function markRequestRead(db: Db, userId: number, requestId: number): Promise<boolean> {
  const n = await db.run(
    `UPDATE notifications n JOIN events e ON e.id = n.event_id SET n.read_at = UTC_TIMESTAMP()
      WHERE n.user_id = ? AND e.request_id = ? AND n.read_at IS NULL`,
    [userId, requestId],
  );
  return n > 0;
}

export function notificationRoutes(db: Db | null, hub: Hub | null = null): Router {
  const router = Router();
  router.use(signedIn);
  const me = (res: Response) => userOf(res)!;

  // The other open tabs of the same person update their bell too
  const refreshBells = (userId: number) => hub?.sendTo(new Set([userId]), "notification", {});

  // The number of requests with something unread
  router.get("/count", async (_req, res) => {
    if (!db) return unavailable(res);
    const q = base(me(res));
    const [row] = await db.rows<{ unread: number }>(`SELECT COUNT(DISTINCT e.request_id) AS unread ${q.from} AND n.read_at IS NULL`, q.params);
    res.json({ unread: Number(row?.unread ?? 0) });
  });

  // One entry per request, the most recent activity first. ?unread=1: those with something unread
  // only; ?before=<lastId of the last entry shown>: the next page.
  router.get("/", async (req, res) => {
    if (!db) return unavailable(res);
    const q = base(me(res));
    const having: string[] = [];
    const params = [...q.params];
    if (req.query.unread === "1") having.push("unread > 0");
    if (req.query.before !== undefined) {
      const before = idOf(req.query.before);
      if (before === null) return fail(res, 400, "invalid_filter");
      having.push("last_id < ?");
      params.push(before);
    }
    const counts = SUMMARY_TYPES.map((type, i) => `SUM(n.read_at IS NULL AND e.type = '${type}') AS c${i}`).join(", ");
    const groups = await db.rows<Record<string, unknown>>(
      `SELECT e.request_id, MAX(n.id) AS last_id, SUM(n.read_at IS NULL) AS unread, ${counts}
         ${q.from}
        GROUP BY e.request_id
        ${having.length ? `HAVING ${having.join(" AND ")}` : ""}
        ORDER BY last_id DESC LIMIT ${PAGE + 1}`,
      params,
    );
    const shown = groups.slice(0, PAGE);

    // For each entry: its request and fund, and its latest event (who, what, when)
    const latest = shown.length
      ? await db.rows<Record<string, unknown>>(
          `SELECT n.id, n.created_at, e.type, e.detail, r.id AS request_id, r.subject, f.id AS fund_id, f.name AS fund_name,
                  a.id AS author_id, a.name AS author_name, a.email AS author_email
             FROM notifications n JOIN events e ON e.id = n.event_id
             JOIN requests r ON r.id = e.request_id
             JOIN funds f ON f.id = e.fund_id
             LEFT JOIN users a ON a.id = e.author_id
            WHERE n.id IN (${shown.map(() => "?").join(", ")})`,
          shown.map((g) => g.last_id),
        )
      : [];
    const byId = new Map(latest.map((l) => [Number(l.id), l]));

    res.json({
      more: groups.length > PAGE,
      rows: shown.flatMap((g) => {
        const l = byId.get(Number(g.last_id));
        if (!l) return [];
        return [
          {
            lastId: Number(g.last_id),
            request: { id: Number(l.request_id), subject: l.subject ?? "" },
            fund: { id: Number(l.fund_id), name: l.fund_name },
            unread: Number(g.unread),
            // Unread, by kind of event: what is new since the person last looked
            news: Object.fromEntries(SUMMARY_TYPES.map((type, i) => [type, Number(g[`c${i}`] ?? 0)]).filter(([, n]) => Number(n) > 0)),
            latest: {
              type: l.type,
              detail: typeof l.detail === "string" ? JSON.parse(l.detail) : (l.detail ?? null),
              createdAt: iso(l.created_at),
              author: l.author_id == null ? null : { id: Number(l.author_id), name: l.author_name ?? "", email: l.author_email ?? "" },
            },
          },
        ];
      }),
    });
  });

  // Everything about one request read (also done by opening the request)
  router.post("/requests/:requestId/read", async (req, res) => {
    if (!db) return unavailable(res);
    const requestId = idOf(req.params.requestId);
    if (requestId === null) return fail(res, 404, "not_found");
    if (await markRequestRead(db, me(res).id, requestId)) refreshBells(me(res).id);
    res.status(204).end();
  });

  router.post("/read-all", async (_req, res) => {
    if (!db) return unavailable(res);
    await db.run("UPDATE notifications SET read_at = UTC_TIMESTAMP() WHERE user_id = ? AND read_at IS NULL", [me(res).id]);
    refreshBells(me(res).id);
    res.status(204).end();
  });

  return router;
}
