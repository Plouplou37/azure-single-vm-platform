import { test } from "node:test";
import assert from "node:assert/strict";
import type { Db } from "./db.ts";
import type { Mail } from "./mail.ts";
import { newsletterMail, sendNewsletters } from "./newsletter.ts";

const recipient = (userId: number, extra: Record<string, unknown> = {}) => ({
  publication_id: 4,
  user_id: userId,
  email: `u${userId}@b.fr`,
  reachable: 1,
  newsletter_opt_out: 0,
  category: "regulatory",
  title: "Changement de prospectus",
  summary: "Les frais du fonds A baissent au 1er janvier.",
  status: "published",
  ...extra,
});

// The rows waiting, then nothing; every UPDATE recorded
function pendingDb(rows: unknown[]) {
  const updates: unknown[][] = [];
  let served = false;
  const db: Db = {
    rows: async <T>() => {
      const answer = served ? [] : rows;
      served = true;
      return answer as T[];
    },
    run: async (_sql: string, params: unknown[] = []) => {
      updates.push(params);
      return 1;
    },
    tx: (work) => work(db),
  };
  return { db, updates };
}

test("the publication e-mail: title, summary, a link to it and to the account page", () => {
  const mail = newsletterMail("a@b.fr", {
    category: "regulatory",
    title: "Changement de prospectus",
    summary: "Les frais baissent.",
    link: "https://platform.test/publications/4",
    accountLink: "https://platform.test/compte",
  });
  assert.equal(mail.to, "a@b.fr");
  assert.equal(mail.subject, "Overlook : Changement de prospectus");
  assert.match(mail.text, /Information réglementaire/);
  assert.match(mail.text, /Les frais baissent\./);
  assert.match(mail.text, /https:\/\/platform\.test\/publications\/4/);
  assert.match(mail.text, /https:\/\/platform\.test\/compte/);
});

test("each recipient waiting gets their e-mail, unless they unsubscribed or cannot be reached", async () => {
  const { db, updates } = pendingDb([
    recipient(1),
    recipient(2, { newsletter_opt_out: 1 }),
    recipient(3, { reachable: 0 }),
    recipient(4, { status: "withdrawn" }),
    recipient(5),
  ]);
  const sent: Mail[] = [];
  const handled = await sendNewsletters(
    db,
    async (mail) => {
      if (mail.to === "u5@b.fr") throw new Error("mailbox full");
      sent.push(mail);
    },
    "https://platform.test",
  );
  assert.equal(handled, 5);
  assert.deepEqual(sent.map((m) => m.to), ["u1@b.fr"]);
  assert.deepEqual(updates, [
    ["sent", 4, 1],
    ["opted_out", 4, 2],
    ["skipped", 4, 3],
    ["skipped", 4, 4],
    ["failed", 4, 5],
  ]);
});

test("without e-mail sending, nothing is kept to be sent later", async () => {
  const { db, updates } = pendingDb([recipient(1), recipient(2, { newsletter_opt_out: 1 })]);
  await sendNewsletters(db, null, "https://platform.test");
  assert.deepEqual(updates, [
    ["skipped", 4, 1],
    ["opted_out", 4, 2],
  ]);
});
