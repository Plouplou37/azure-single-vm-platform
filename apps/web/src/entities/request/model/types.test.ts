import { test } from "node:test";
import assert from "node:assert/strict";
import { describeHistory, diffLines, legacyLines, personName } from "./types.ts";

const anne = { id: 1, name: "Anne", email: "anne@x.fr" };

test("history lines read in French", () => {
  const at = "2026-11-10T10:00:00Z";
  assert.equal(describeHistory({ id: 1, type: "request.taken", detail: null, createdAt: at, author: anne }), "Anne a pris en charge le conseil");
  assert.equal(
    describeHistory({ id: 2, type: "request.status_changed", detail: { from: "in_progress", to: "waiting_adviser" }, createdAt: at, author: anne }),
    "Anne a passé le conseil en « Attente conseiller »",
  );
  assert.equal(
    describeHistory({ id: 3, type: "request.closed", detail: { outcome: "not_followed" }, createdAt: at, author: anne }),
    "Anne a clôturé le conseil : refusé",
  );
});

test("a closure proposed by a manager, then validated or contested by an adviser", () => {
  const at = "2026-11-10T10:00:00Z";
  const marc = { id: 2, name: "Marc", email: "marc@x.fr" };
  assert.equal(
    describeHistory({ id: 4, type: "request.close_proposed", detail: { from: "in_progress", outcome: "followed" }, createdAt: at, author: marc }),
    "Marc a proposé de clôturer le conseil : accepté",
  );
  assert.equal(
    describeHistory({ id: 5, type: "request.close_contested", detail: { reason: "Ordre non passé", outcome: "followed" }, createdAt: at, author: anne }),
    "Anne a contesté la clôture : Ordre non passé",
  );
  assert.equal(
    describeHistory({ id: 6, type: "request.closed", detail: { from: "closing", outcome: "followed" }, createdAt: at, author: anne }),
    "Anne a validé la clôture : accepté",
  );
});

test("a person is named by their name, else their e-mail", () => {
  assert.equal(personName(anne), "Anne");
  assert.equal(personName({ id: 2, name: "", email: "b@x.fr" }), "b@x.fr");
  assert.equal(personName(null), "—");
});

test("what changed between two versions, line by line", () => {
  const apple = { instrument: "Apple", isin: "US0378331005", side: "sell" as const, amount: "2", unit: "PCT" as const };
  const total = { instrument: "TotalEnergies", isin: "FR0000120271", side: "buy" as const, amount: "2", unit: "PCT" as const };
  const lvmh = { instrument: "LVMH", isin: "", side: "buy" as const, amount: "1", unit: "PCT" as const };
  const changes = diffLines([apple, total], [{ ...apple, amount: "3" }, lvmh]);
  assert.deepEqual(
    changes.map((c) => [c.status, c.line.instrument, c.status === "changed" ? c.before.amount : null]),
    [
      ["changed", "Apple", "2"],
      ["added", "LVMH", null],
      ["removed", "TotalEnergies", null],
    ],
  );
  assert.deepEqual(diffLines([apple], [apple]).map((c) => c.status), ["same"]);
});

test("a request from before the lines reads as lines", () => {
  const switched = legacyLines({ isin: "US0378331005", direction: "switch", targetIsin: "FR0000120271", amount: "2 %", rationale: "r" });
  assert.deepEqual(switched.map((l) => [l.side, l.isin, l.amount]), [
    ["sell", "US0378331005", "2 %"],
    ["buy", "FR0000120271", "2 %"],
  ]);
  assert.deepEqual(legacyLines({ isin: "US0378331005", direction: "buy", targetIsin: null, amount: "100 parts", rationale: "r" }).map((l) => l.side), ["buy"]);
});
