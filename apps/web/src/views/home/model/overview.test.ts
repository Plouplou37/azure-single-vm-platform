import { test } from "node:test";
import assert from "node:assert/strict";
import type { RequestSummary } from "@/entities/request";
import { overdue, parisToday, refusalRate, silentFunds, todoGroups, type FundActivity } from "./overview.ts";

const request = (id: number, over: Partial<RequestSummary>): RequestSummary =>
  ({ id, status: "new", mySide: "manager", urgency: "normal", desiredOn: null, updatedAt: "2026-11-10T10:00:00Z", ...over }) as RequestSummary;

test("the conseils waiting for the user, by what they have to do, the urgent and oldest first", () => {
  const groups = todoGroups([
    request(1, { updatedAt: "2026-11-12T10:00:00Z" }),
    request(2, { updatedAt: "2026-11-14T10:00:00Z", urgency: "high" }),
    request(3, { updatedAt: "2026-11-01T10:00:00Z" }),
    request(4, { status: "in_progress" }),
    request(5, { status: "waiting_adviser", mySide: "adviser" }),
    request(6, { status: "draft", mySide: "adviser" }),
    request(7, { status: "closing", mySide: "adviser" }),
    request(8, { status: "closing", mySide: "manager" }), // the managers wait: nothing for them to do
  ]);
  assert.deepEqual(
    groups.map((g) => [g.key, g.rows.map((r) => r.id)]),
    [
      ["to_take", [2, 3, 1]],
      ["in_analysis", [4]],
      ["to_validate", [7]],
      ["to_answer", [5]],
      ["drafts", [6]],
    ],
  );
  assert.deepEqual(todoGroups([]), []);
});

const fund = (id: number, lastSentAt: string | null, name = `F${id}`): FundActivity => ({
  id,
  name,
  side: "manager",
  sent: 0,
  accepted: 0,
  refused: 0,
  openRequests: 0,
  lastSentAt,
});

test("the funds without a conseil for 30 days, those that never had one first", () => {
  const now = new Date("2026-11-18T12:00:00Z");
  const silent = silentFunds([fund(1, "2026-11-10T09:00:00Z"), fund(2, "2026-09-01T09:00:00Z"), fund(3, null), fund(4, "2026-10-19T09:00:00Z")], now);
  assert.deepEqual(
    silent.map((s) => [s.fund.id, s.days]),
    [
      [3, null],
      [2, 78],
      [4, 30],
    ],
  );
});

test("the share of the decided conseils refused", () => {
  assert.equal(refusalRate({ accepted: 2, refused: 1 }), 33);
  assert.equal(refusalRate({ accepted: 0, refused: 0 }), null);
});

test("a desired date gone by, in Paris", () => {
  // 23:30 UTC on the 17th is already the 18th in Paris
  const today = parisToday(new Date("2026-11-17T23:30:00Z"));
  assert.equal(today, "2026-11-18");
  assert.equal(overdue({ desiredOn: "2026-11-17", status: "new" }, today), true);
  assert.equal(overdue({ desiredOn: "2026-11-18", status: "new" }, today), false);
  assert.equal(overdue({ desiredOn: "2026-11-17", status: "closed" }, today), false);
  assert.equal(overdue({ desiredOn: null, status: "new" }, today), false);
});
