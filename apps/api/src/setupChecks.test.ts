import { test } from "node:test";
import assert from "node:assert/strict";
import { rangeChecks } from "./setupChecks.ts";

test("one entry per range, its points together, ranges by name", () => {
  const checks = rangeChecks(
    [{ id: 3, name: "Gamme Été" }],
    [{ id: 1, name: "Gamme Bêta" }],
    [
      { range_id: 1, range_name: "Gamme Bêta", organisation_id: 7, organisation_name: "Cabinet Martin", side: "adviser" },
      { range_id: 3, range_name: "Gamme Été", organisation_id: 8, organisation_name: "Cabinet Durand", side: "adviser" },
      { range_id: 1, range_name: "Gamme Bêta", organisation_id: 9, organisation_name: "Cabinet Petit", side: "adviser" },
    ],
  );
  assert.deepEqual(checks, [
    {
      id: 1,
      name: "Gamme Bêta",
      noManager: false,
      noLead: true,
      unfollowed: [
        { id: 7, name: "Cabinet Martin", side: "adviser" },
        { id: 9, name: "Cabinet Petit", side: "adviser" },
      ],
    },
    { id: 3, name: "Gamme Été", noManager: true, noLead: false, unfollowed: [{ id: 8, name: "Cabinet Durand", side: "adviser" }] },
  ]);
});

test("ids from MySQL as strings are numbers; nothing to set up: an empty list", () => {
  const checks = rangeChecks([{ id: "4" as unknown as number, name: "Gamme D" }], [], []);
  assert.equal(checks[0]?.id, 4);
  assert.deepEqual(rangeChecks([], [], []), []);
});
