// Notifications: who is told about each business event, and the task that turns the events not
// processed yet into notifications (in the app, live, and by e-mail when sending is set up).
//
// Who is told, among the fund's current members (never the person who did it): everyone on the
// other side, readers included. A request belongs to its fund, not to one person: what an adviser
// does goes to all the managers, what a manager does to all the advisers. A reminder (nothing
// happened for 5, then 10 business days) goes to the whole side expected to act. An internal note
// goes to the other managers only; a reopening (by an administrator) to both sides. A closure
// proposed by a manager goes to the advisers, who validate it (then the managers are told) or
// contest it (the managers too).
// Someone whose access has ended is no longer told anything.
// E-mail: at most one per request until the person has been back to it. While they still have an
// unread notification on that request, the next events add to the bell, not to their mailbox.
// Never to someone who turned these e-mails off on their account page (request_email_opt_out):
// they still get the notification in the bell.
import type { Db } from "./db.ts";
import { currentAccess } from "./access.ts";
import type { Hub } from "./live.ts";
import { notificationMail, type Mailer } from "./mail.ts";

export type EventRow = { id: number; type: string; fund_id: number | null; request_id: number | null; author_id: number | null };
type Side = "adviser" | "manager";
export type Member = { userId: number; email: string; side: Side; level: "reader" | "contributor" };

export function recipientsFor(event: Pick<EventRow, "type" | "author_id">, request: { status: string }, members: Member[]): number[] {
  const side = sideToTell(event, request, members);
  if (side === null) return [];
  return [...new Set(members.filter((m) => (side === "both" || m.side === side) && m.userId !== event.author_id).map((m) => m.userId))];
}

// The side opposite the person who acted, or for a reminder the side expected to act
function sideToTell(event: Pick<EventRow, "type" | "author_id">, request: { status: string }, members: Member[]): Side | "both" | null {
  switch (event.type) {
    case "request.created":
      return "manager"; // only an adviser creates a request
    case "request.taken":
    case "request.status_changed":
    case "request.close_proposed":
      return "adviser"; // only a manager does these
    case "request.close_contested":
      return "manager"; // only an adviser does it
    case "request.closed": {
      // Validated by an adviser: the managers. Closed by a manager (before closures were validated): the advisers.
      const author = members.find((m) => m.userId === event.author_id);
      return author?.side === "manager" ? "adviser" : "manager";
    }
    case "request.message_added":
    case "request.amended": {
      // Either side writes: the author's side among the current members. Gone already: nobody.
      const author = members.find((m) => m.userId === event.author_id);
      return author ? (author.side === "adviser" ? "manager" : "adviser") : null;
    }
    case "request.reminder":
      return request.status === "waiting_adviser" || request.status === "closing" ? "adviser" : "manager";
    case "request.note_added":
      return "manager"; // never the advisers: an internal note
    case "request.reopened":
      return "both";
    default:
      return null;
  }
}

type Context = { hub: Hub | null; mailer: Mailer | null; publicUrl: string };

// Handles the events not processed yet, in order, a batch at a time. Several API processes could
// run it at once: SKIP LOCKED gives each event to one of them only.
export async function processEvents(db: Db, { hub, mailer, publicUrl }: Context): Promise<number> {
  let handled = 0;
  for (let round = 0; round < 20; round++) {
    const sent: { userIds: number[]; emails: string[]; requestId: number | null }[] = [];
    const count = await db.tx(async (t) => {
      const events = await t.rows<EventRow>(
        "SELECT id, type, fund_id, request_id, author_id FROM events WHERE processed_at IS NULL ORDER BY id LIMIT 50 FOR UPDATE SKIP LOCKED",
      );
      for (const event of events) {
        if (event.request_id === null || event.fund_id === null) continue; // nothing to tell anyone yet
        const [request] = await t.rows<{ status: string }>(
          "SELECT status FROM requests WHERE id = ?",
          [event.request_id],
        );
        if (!request) continue;
        // Whoever sees the conseil now: the people following the range of one of its active funds
        // (one range: the funds of a conseil are in the same one; DISTINCT should one have moved)
        const members = await t.rows<{ user_id: number; email: string; side: Member["side"]; level: Member["level"]; request_email_opt_out?: number }>(
          `SELECT DISTINCT fa.user_id, u.email, fa.side, fa.level, u.request_email_opt_out
             FROM range_access fa JOIN users u ON u.id = fa.user_id
             LEFT JOIN organisations o ON o.id = u.organisation_id
            WHERE fa.range_id IN (SELECT f.range_id FROM request_funds rf JOIN funds f ON f.id = rf.fund_id WHERE rf.request_id = ? AND f.active)
              AND u.active AND (o.id IS NULL OR o.active) AND ${currentAccess("fa")}`,
          [event.request_id],
        );
        const list = members.map((m) => ({ userId: Number(m.user_id), email: m.email, side: m.side, level: m.level }));
        const userIds = recipientsFor({ type: event.type, author_id: event.author_id === null ? null : Number(event.author_id) }, request, list);
        if (userIds.length === 0) continue;
        // Those who turned the e-mails off, and those who already have something unread on this
        // request (they got their e-mail then): the bell only
        const noMail = new Set(members.filter((m) => Number(m.request_email_opt_out ?? 0)).map((m) => Number(m.user_id)));
        const pending = await t.rows<{ user_id: number }>(
          `SELECT DISTINCT n.user_id FROM notifications n JOIN events e ON e.id = n.event_id
            WHERE e.request_id = ? AND n.read_at IS NULL AND n.user_id IN (${userIds.map(() => "?").join(", ")})`,
          [event.request_id, ...userIds],
        );
        const alreadyTold = new Set(pending.map((p) => Number(p.user_id)));
        await t.run(
          `INSERT IGNORE INTO notifications (user_id, event_id) VALUES ${userIds.map(() => "(?, ?)").join(", ")}`,
          userIds.flatMap((id) => [id, event.id]),
        );
        sent.push({
          userIds,
          emails: list.filter((m) => userIds.includes(m.userId) && !alreadyTold.has(m.userId) && !noMail.has(m.userId)).map((m) => m.email),
          requestId: Number(event.request_id),
        });
      }
      if (events.length) {
        await t.run(`UPDATE events SET processed_at = UTC_TIMESTAMP() WHERE id IN (${events.map(() => "?").join(", ")})`, events.map((e) => e.id));
      }
      return events.length;
    });
    handled += count;

    // After the commit: the bell of the open pages, then the e-mails (a link only, never content)
    for (const s of sent) {
      hub?.sendTo(new Set(s.userIds), "notification", {});
      if (!mailer) continue;
      for (const to of s.emails) {
        await mailer(notificationMail(to, `${publicUrl}/conseils/${s.requestId}`)).catch((err: unknown) => {
          console.error(`Notification e-mail to ${to} not sent:`, err instanceof Error ? err.message : err);
        });
      }
    }
    if (count < 50) break;
  }
  return handled;
}
