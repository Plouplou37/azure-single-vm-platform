import { test } from "node:test";
import assert from "node:assert/strict";
import { progressOf, stepsOf, turnOf } from "./progress.ts";
import type { RequestDetail } from "./types.ts";

const anne = { id: 1, name: "Anne", email: "anne@cgp.fr" }; // the adviser who sent it
const marc = { id: 2, name: "Marc", email: "marc@sdg.fr" }; // the manager who took it
const at = "2026-11-10T13:03:00.000Z";

const request = (over: Partial<RequestDetail>) =>
  ({
    status: "new",
    outcome: null,
    assignee: null,
    author: anne,
    mySide: null,
    submittedAt: at,
    createdAt: at,
    closedAt: null,
    history: [],
    ...over,
  }) as RequestDetail;

test("sent: the ball is with the managers, theirs to take it", () => {
  const r = request({ mySide: "manager" });
  assert.deepEqual(turnOf(r, marc.id), { side: "manager", mine: true, title: "À vous de jouer", detail: "Prenez en charge ce conseil" });
  assert.equal(turnOf({ ...r, mySide: "adviser" }, anne.id).title, "Au tour du gérant");
  assert.deepEqual(
    stepsOf(r).map((s) => s.state),
    ["done", "current", "todo", "todo"],
  );
  assert.equal(progressOf(stepsOf(r)), 1 / 3);
});

test("in analysis: the one who took it answers; the adviser sees who", () => {
  const r = request({
    status: "in_progress",
    assignee: marc,
    history: [{ id: 1, type: "request.taken", detail: { from: "new", to: "in_progress" }, createdAt: "2026-11-10T13:30:00.000Z", author: marc }],
  });
  assert.equal(turnOf({ ...r, mySide: "manager" }, marc.id).title, "À vous de répondre");
  assert.equal(turnOf({ ...r, mySide: "manager" }, 99).title, "Au tour de votre équipe");
  assert.deepEqual(turnOf({ ...r, mySide: "adviser" }, anne.id), { side: "manager", mine: false, title: "Au tour du gérant", detail: "Marc analyse le conseil" });
  const steps = stepsOf(r);
  assert.deepEqual(steps[1], { label: "Pris en charge", state: "done", at: "2026-11-10T13:30:00.000Z" });
  assert.equal(steps[2]!.state, "current");
  assert.equal(progressOf(steps), 2 / 3);
});

test("waiting for the adviser: the ball changes side", () => {
  const r = request({ status: "waiting_adviser", assignee: marc });
  assert.deepEqual(turnOf({ ...r, mySide: "adviser" }, anne.id), { side: "adviser", mine: true, title: "À vous de répondre", detail: "Le gérant attend votre retour" });
  assert.equal(turnOf({ ...r, mySide: "manager" }, marc.id).detail, "Le gérant attend le retour de Anne");
  assert.equal(turnOf({ ...r, mySide: null }, 50).title, "Au tour du conseiller");
});

test("a closure to validate: the ball is with the advisers, the last step is current", () => {
  const r = request({ status: "closing", outcome: "followed", assignee: marc });
  assert.deepEqual(turnOf({ ...r, mySide: "adviser" }, anne.id), {
    side: "adviser",
    mine: true,
    title: "Clôture à valider",
    detail: "Issue proposée : Accepté : validez-la ou contestez-la",
  });
  assert.deepEqual(turnOf({ ...r, mySide: "manager" }, marc.id), { side: "adviser", mine: false, title: "Clôture proposée au conseiller", detail: "Issue proposée : Accepté" });
  const steps = stepsOf(r);
  assert.deepEqual(steps.map((s) => s.state), ["done", "done", "done", "current"]);
  assert.deepEqual([steps[3]!.label, steps[3]!.at], ["Clôture à valider", null]);
});

test("closed: nobody has the ball, every step is done", () => {
  const r = request({ status: "closed", outcome: "followed", assignee: marc, closedAt: "2026-11-12T09:00:00.000Z" });
  assert.deepEqual(turnOf(r, anne.id), { side: null, mine: false, title: "Conseil clôturé", detail: "Issue : Accepté" });
  const steps = stepsOf(r);
  assert.deepEqual(steps.map((s) => s.state), ["done", "done", "done", "done"]);
  assert.equal(steps[3]!.at, "2026-11-12T09:00:00.000Z");
  assert.equal(progressOf(steps), 1);
});
