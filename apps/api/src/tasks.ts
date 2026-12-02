// The API's background tasks, in the API process itself (no separate worker, no job queue):
// - notifications and publication e-mails: right after each change (kick), and every 30 seconds
//   in case one was missed;
// - every hour: reminders on requests left waiting, and the purge of uploads never sent.
// One run at a time per task; an error is logged and the next run tries again.
import { parisToday } from "./access.ts";
import { audit } from "./audit.ts";
import { businessDaysBetween, parisDate } from "./calendar.ts";
import type { Db } from "./db.ts";
import type { Storage } from "./files/storage.ts";
import type { Hub } from "./live.ts";
import type { Mailer } from "./mail.ts";
import { sendNewsletters } from "./newsletter.ts";
import { processEvents } from "./notifications.ts";

export const REMINDER_DAYS = [5, 10]; // business days without activity: first, then second reminder

type Options = { db: Db; hub: Hub; mailer: Mailer | null; publicUrl: string; storage: Storage | null };

// The reminder a request is due, given how many business days it has waited and the last level sent
// since its last activity: 0 = none
export function reminderDue(waitingDays: number, levelSent: number): number {
  const due = REMINDER_DAYS.filter((days) => waitingDays >= days).length;
  return due > levelSent ? due : 0;
}

// Open requests without activity for 5, then 10 business days: a request.reminder event, which the
// notification task turns into notifications for whoever is expected to act
export async function createReminders(db: Db, today = parisToday()): Promise<number> {
  const rows = await db.rows<{ id: number; fund_id: number; updated_at: Date | string; level_sent: number | null }>(
    `SELECT r.id, r.fund_id, r.updated_at,
            (SELECT MAX(CAST(JSON_EXTRACT(e.detail, '$.level') AS UNSIGNED)) FROM events e
              WHERE e.request_id = r.id AND e.type = 'request.reminder' AND e.created_at >= r.updated_at) AS level_sent
       FROM requests r JOIN funds f ON f.id = r.fund_id
      WHERE r.status NOT IN ('closed', 'draft') AND f.active
      LIMIT 5000`,
  );
  let created = 0;
  for (const r of rows) {
    const since = parisDate(r.updated_at instanceof Date ? r.updated_at : new Date(`${String(r.updated_at).replace(" ", "T")}Z`));
    const days = businessDaysBetween(since, today);
    const level = reminderDue(days, Number(r.level_sent ?? 0));
    if (!level) continue;
    await db.run("INSERT INTO events (type, fund_id, request_id, author_id, detail) VALUES ('request.reminder', ?, ?, NULL, ?)", [
      r.fund_id,
      r.id,
      JSON.stringify({ level, days }),
    ]);
    created++;
  }
  return created;
}

// Files uploaded more than a day ago and never attached to a message, a publication or an official
// document (or taken off a draft): removed, and recorded
export async function purgeUnsentUploads(db: Db, storage: Storage): Promise<number> {
  const rows = await db.rows<{ id: number; fund_id: number | null; name: string; storage_key: string }>(
    `SELECT id, fund_id, name, storage_key FROM documents
      WHERE request_id IS NULL AND publication_id IS NULL AND created_at < UTC_TIMESTAMP() - INTERVAL 1 DAY
        AND NOT EXISTS (SELECT 1 FROM official_documents od WHERE od.document_id = documents.id)
      LIMIT 500`,
  );
  let purged = 0;
  for (const doc of rows) {
    const deleted = await db.tx(async (t) => {
      const n = await t.run(
        `DELETE FROM documents WHERE id = ? AND request_id IS NULL AND publication_id IS NULL
            AND NOT EXISTS (SELECT 1 FROM official_documents od WHERE od.document_id = documents.id)`,
        [doc.id],
      );
      const fundId = doc.fund_id == null ? null : Number(doc.fund_id);
      if (n) await audit(t, { action: "document.purged", actor: null, object: { type: "document", id: Number(doc.id) }, fundId, detail: { name: doc.name, reason: "never_sent" } });
      return n > 0;
    });
    // Attached meanwhile (between the list above and this DELETE): its row stays, so its file too
    if (!deleted) continue;
    await storage.remove(doc.storage_key);
    purged++;
  }
  return purged;
}

// One run at a time: a call while running is remembered and done right after
function single(name: string, work: () => Promise<unknown>) {
  let running = false;
  let again = false;
  const run = async (): Promise<void> => {
    if (running) {
      again = true;
      return;
    }
    running = true;
    try {
      await work();
    } catch (err) {
      console.error(`Task ${name} failed:`, err instanceof Error ? err.message : err);
    } finally {
      running = false;
    }
    if (again) {
      again = false;
      await run();
    }
  };
  return run;
}

export function startTasks({ db, hub, mailer, publicUrl, storage }: Options) {
  const notify = single("notifications", async () => {
    await processEvents(db, { hub, mailer, publicUrl });
    await sendNewsletters(db, mailer, publicUrl);
  });
  const hourly = single("hourly", async () => {
    await createReminders(db);
    await notify();
    if (storage) await purgeUnsentUploads(db, storage);
  });

  const timers = [setInterval(() => void notify(), 30_000), setInterval(() => void hourly(), 60 * 60_000)];
  timers.forEach((t) => t.unref()); // never what keeps the process alive
  setTimeout(() => void hourly(), 15_000).unref(); // a first pass shortly after starting

  return {
    kick: () => void notify(), // right after a change is committed
    stop: () => timers.forEach(clearInterval),
  };
}
