import { test } from "node:test";
import assert from "node:assert/strict";
import { businessDaysBetween, frenchHolidays, isBusinessDay } from "./calendar.ts";
import type { Db } from "./db.ts";
import { createHub } from "./live.ts";
import { processEvents, recipientsFor, type Member } from "./notifications.ts";
import { reminderDue } from "./tasks.ts";

// Fund members: 1 = the adviser who wrote the request, 2 and 3 = managers, 4 = read-only manager
const members: Member[] = [
  { userId: 1, email: "cgp@x.fr", side: "adviser", level: "contributor" },
  { userId: 2, email: "g1@x.fr", side: "manager", level: "contributor" },
  { userId: 3, email: "g2@x.fr", side: "manager", level: "contributor" },
  { userId: 4, email: "lecteur@x.fr", side: "manager", level: "reader" },
];
const fresh = { authorId: 1, assignedTo: null, status: "new" };
const taken = { authorId: 1, assignedTo: 2, status: "in_progress" };
const sorted = (ids: number[]) => [...ids].sort();

test("a new request goes to the whole manager side, readers included, never to its author", () => {
  assert.deepEqual(sorted(recipientsFor({ type: "request.created", author_id: 1 }, fresh, members)), [2, 3, 4]);
});

test("a message goes to the whole other side", () => {
  assert.deepEqual(sorted(recipientsFor({ type: "request.message_added", author_id: 1 }, taken, members)), [2, 3, 4]);
  assert.deepEqual(recipientsFor({ type: "request.message_added", author_id: 2 }, taken, members), [1]);
});

test("taken, status changed, closure proposed: the adviser side, never the manager who did it", () => {
  for (const type of ["request.taken", "request.status_changed", "request.close_proposed"]) {
    assert.deepEqual(recipientsFor({ type, author_id: 2 }, taken, members), [1], type);
  }
});

test("a closure validated or contested by an adviser: the manager side", () => {
  const closing = { ...taken, status: "closing" };
  assert.deepEqual(sorted(recipientsFor({ type: "request.closed", author_id: 1 }, { ...taken, status: "closed" }, members)), [2, 3, 4]);
  assert.deepEqual(sorted(recipientsFor({ type: "request.close_contested", author_id: 1 }, closing, members)), [2, 3, 4]);
  // Closed by a manager, before the closures were validated: the advisers, as then
  assert.deepEqual(recipientsFor({ type: "request.closed", author_id: 2 }, { ...taken, status: "closed" }, members), [1]);
});

test("reminders go to the side expected to act", () => {
  assert.deepEqual(sorted(recipientsFor({ type: "request.reminder", author_id: null }, fresh, members)), [2, 3, 4]);
  assert.deepEqual(sorted(recipientsFor({ type: "request.reminder", author_id: null }, taken, members)), [2, 3, 4]);
  assert.deepEqual(recipientsFor({ type: "request.reminder", author_id: null }, { ...taken, status: "waiting_adviser" }, members), [1]);
  assert.deepEqual(recipientsFor({ type: "request.reminder", author_id: null }, { ...taken, status: "closing" }, members), [1]); // a closure to validate
});

test("someone whose access has ended is no longer told, nor does what they wrote reach anyone", () => {
  const withoutAdviser = members.filter((m) => m.userId !== 1);
  assert.deepEqual(recipientsFor({ type: "request.close_proposed", author_id: 2 }, taken, withoutAdviser), []);
  assert.deepEqual(recipientsFor({ type: "request.message_added", author_id: 1 }, taken, withoutAdviser), []);
});

test("French public holidays and business days", () => {
  assert.ok(frenchHolidays(2026).includes("2026-04-06")); // Easter Monday 2026
  assert.ok(frenchHolidays(2026).includes("2026-05-14")); // Ascension 2026
  assert.equal(isBusinessDay("2026-11-11"), false); // Armistice
  assert.equal(isBusinessDay("2026-11-14"), false); // Saturday
  assert.equal(isBusinessDay("2026-11-12"), true);
  assert.equal(businessDaysBetween("2026-11-09", "2026-11-16"), 4); // Monday to Monday, with 11 November
  assert.equal(businessDaysBetween("2026-11-16", "2026-11-23"), 5);
});

test("reminders: after 5 business days, then after 10, never twice", () => {
  assert.equal(reminderDue(4, 0), 0);
  assert.equal(reminderDue(5, 0), 1);
  assert.equal(reminderDue(7, 1), 0); // already reminded since the last activity
  assert.equal(reminderDue(10, 1), 2);
  assert.equal(reminderDue(12, 0), 2); // nothing sent yet: straight to the second
  assert.equal(reminderDue(30, 2), 0);
});

test("one e-mail per request until the person has been back to it", async () => {
  const sent: string[] = [];
  const db: Db = {
    rows: async <T>(sql: string) => {
      if (sql.includes("FROM events WHERE processed_at IS NULL")) return (sent.length || db === null ? [] : [{ id: 51, type: "request.message_added", fund_id: 5, request_id: 8, author_id: 2 }]) as T[];
      if (sql.startsWith("SELECT author_id, assigned_to, status FROM requests")) return [{ author_id: 1, assigned_to: 2, status: "in_progress" }] as T[];
      if (sql.includes("FROM range_access fa JOIN users u")) return members.map((m) => ({ user_id: m.userId, email: m.email, side: m.side, level: m.level })) as T[];
      if (sql.startsWith("SELECT DISTINCT n.user_id FROM notifications")) return [{ user_id: 1 }] as T[]; // still has an unread one on it
      return [];
    },
    run: async (sql) => {
      if (sql.startsWith("UPDATE events")) sent.push("done");
      return 1;
    },
    tx: (work) => work(db),
  };
  const mails: string[] = [];
  await processEvents(db, { hub: null, mailer: async (m) => void mails.push(m.to), publicUrl: "https://p.test" });
  assert.deepEqual(mails, []); // the bell, yes; a second e-mail, no
});

test("processing an event: notifications written, event marked done, bell and e-mail sent after", async () => {
  const changes: { sql: string; params: unknown[] }[] = [];
  const db: Db = {
    rows: async <T>(sql: string) => {
      if (sql.includes("FROM events WHERE processed_at IS NULL")) {
        const done = changes.some((c) => c.sql.startsWith("UPDATE events SET processed_at"));
        return (done ? [] : [{ id: 50, type: "request.message_added", fund_id: 5, request_id: 8, author_id: 2 }]) as T[];
      }
      if (sql.startsWith("SELECT status FROM requests")) return [{ status: "in_progress" }] as T[];
      if (sql.includes("FROM range_access fa JOIN users u")) return members.map((m) => ({ user_id: m.userId, email: m.email, side: m.side, level: m.level })) as T[];
      return [];
    },
    run: async (sql, params = []) => {
      changes.push({ sql, params });
      return 1;
    },
    tx: (work) => work(db),
  };
  const hub = createHub();
  const bells: number[] = [];
  for (const id of [1, 2]) hub.add({ user: { id, email: "", name: "", isAdmin: false, isAuditor: false, organisationId: null, canPublish: false }, send: () => bells.push(id) });
  const mails: { to: string; text: string }[] = [];

  const handled = await processEvents(db, { hub, mailer: async (m) => void mails.push(m), publicUrl: "https://p.test" });
  assert.equal(handled, 1);
  assert.deepEqual(changes[0]!.params, [1, 50]); // the author of the request, not the manager who wrote
  assert.match(changes[1]!.sql, /^UPDATE events SET processed_at/);
  assert.deepEqual(bells, [1]);
  assert.deepEqual(mails.map((m) => m.to), ["cgp@x.fr"]);
  assert.match(mails[0]!.text, /https:\/\/p\.test\/conseils\/8/);
});

test("someone who turned the e-mails about conseils off gets the bell, not the e-mail", async () => {
  const changes: { sql: string; params: unknown[] }[] = [];
  const db: Db = {
    rows: async <T>(sql: string) => {
      if (sql.includes("FROM events WHERE processed_at IS NULL")) {
        const done = changes.some((c) => c.sql.startsWith("UPDATE events SET processed_at"));
        return (done ? [] : [{ id: 52, type: "request.created", fund_id: 5, request_id: 9, author_id: 1 }]) as T[];
      }
      if (sql.startsWith("SELECT status FROM requests")) return [{ status: "new" }] as T[];
      if (sql.includes("FROM range_access fa JOIN users u")) {
        return members.map((m) => ({ user_id: m.userId, email: m.email, side: m.side, level: m.level, request_email_opt_out: m.userId === 3 ? 1 : 0 })) as T[];
      }
      return [];
    },
    run: async (sql, params = []) => {
      changes.push({ sql, params });
      return 1;
    },
    tx: (work) => work(db),
  };
  const mails: string[] = [];
  await processEvents(db, { hub: null, mailer: async (m) => void mails.push(m.to), publicUrl: "https://p.test" });
  assert.deepEqual(changes[0]!.params, [2, 52, 3, 52, 4, 52]); // every manager is notified, in the bell
  assert.deepEqual(mails, ["g1@x.fr", "lecteur@x.fr"]); // but no e-mail for the one who turned them off
});
