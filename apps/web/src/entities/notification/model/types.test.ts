import { test } from "node:test";
import assert from "node:assert/strict";
import { describeEntry, type NotificationEntry } from "./types.ts";

const entry = (unread: number, news: NotificationEntry["news"]): NotificationEntry => ({
  lastId: 40,
  request: { id: 8, subject: "Frais" },
  fund: { id: 5, name: "Fonds A" },
  unread,
  news,
  latest: { type: "request.message_added", detail: null, createdAt: "2026-11-10T15:00:00Z", author: { id: 9, name: "Anne", email: "a@x.fr" } },
});

test("one unread event reads as it happened; several are summed up", () => {
  assert.deepEqual(describeEntry(entry(1, { "request.message_added": 1 })), { text: "Anne a répondu", href: "/conseils/8" });
  assert.equal(describeEntry(entry(5, { "request.message_added": 5 })).text, "5 nouvelles réponses");
  assert.equal(describeEntry(entry(6, { "request.message_added": 5, "request.taken": 1 })).text, "5 nouvelles réponses · prise en charge");
  assert.equal(describeEntry(entry(2, { "request.created": 1, "request.message_added": 1 })).text, "Nouveau conseil · nouvelle réponse");
});

test("nothing unread: the latest event", () => {
  assert.equal(describeEntry(entry(0, {})).text, "Anne a répondu");
});

test("a closure to validate, contested, validated", () => {
  const latest = (type: string, detail: Record<string, unknown> | null = null) => ({ ...entry(1, {}), latest: { ...entry(1, {}).latest, type, detail } });
  assert.equal(describeEntry(latest("request.close_proposed")).text, "Anne propose de clôturer le conseil : à valider");
  assert.equal(describeEntry(latest("request.close_contested")).text, "Anne a contesté la clôture");
  assert.equal(describeEntry(latest("request.closed", { from: "closing" })).text, "Anne a validé la clôture");
  assert.equal(describeEntry(latest("request.closed", { from: "in_progress" })).text, "Anne a clôturé le conseil"); // before the validation existed
  assert.equal(describeEntry(entry(2, { "request.close_proposed": 1, "request.message_added": 1 })).text, "Nouvelle réponse · clôture à valider");
});
