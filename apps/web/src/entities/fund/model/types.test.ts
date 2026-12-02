import { test } from "node:test";
import assert from "node:assert/strict";
import { byOrganisation, groupByRange, onlyFund, personName, roleText, shareClassLabel, splitMembers, type FundMember, type MyFund } from "./types.ts";

test("the user's place on a fund, in a few words", () => {
  assert.equal(roleText({ side: "manager" }), "Gérant");
  assert.equal(roleText({ side: "adviser" }), "Conseiller");
  assert.equal(roleText({ side: null }), "Vue d'administration");
});

const fund = (id: number, side: MyFund["side"]): MyFund => ({
  id,
  name: `F${id}`,
  active: true,
  range: { id: 1, name: "Gamme" },
  side,
  level: side ? "contributor" : null,
  leadManagers: [],
  openRequests: 0,
  lastActivityAt: null,
});

test("« Fonds » opens the fund directly for a manager or an adviser who follows only one", () => {
  assert.equal(onlyFund([fund(7, "manager")])?.id, 7);
  assert.equal(onlyFund([fund(8, "adviser")])?.id, 8);
  assert.equal(onlyFund([fund(7, "manager"), fund(8, "adviser")]), null);
  assert.equal(onlyFund([]), null);
  assert.equal(onlyFund(null), null); // list unavailable
  assert.equal(onlyFund([fund(7, null)]), null); // an administrator or an auditor keeps the list
});

test("the « Fonds » page: by range, ranges and funds by name, the funds without a range last", () => {
  const leads = [{ id: 3, name: "Paul", email: "p@b.fr" }];
  const inRange = (id: number, name: string, range: MyFund["range"]): MyFund => ({ ...fund(id, "manager"), name, range, leadManagers: range ? leads : [] });
  const groups = groupByRange([
    inRange(1, "Horizon Moderate", { id: 2, name: "Horizon" }),
    inRange(2, "test", null),
    inRange(3, "Atlas Europe", { id: 5, name: "Atlas" }),
    inRange(4, "Horizon Balanced", { id: 2, name: "Horizon" }),
  ]);
  assert.deepEqual(
    groups.map((g) => [g.range?.name ?? null, g.funds.map((f) => f.name)]),
    [
      ["Atlas", ["Atlas Europe"]],
      ["Horizon", ["Horizon Balanced", "Horizon Moderate"]],
      [null, ["test"]],
    ],
  );
  // The range's own: the user's side and level, its lead managers
  assert.deepEqual([groups[1]!.side, groups[1]!.level, groups[1]!.leadManagers], ["manager", "contributor", leads]);
  assert.deepEqual(groupByRange([]), []);
});

const member = (id: number, side: FundMember["side"], lead = false, organisation: string | null = null): FundMember => ({
  id,
  name: `M${id}`,
  email: `m${id}@b.fr`,
  side,
  level: "contributor",
  lead,
  organisation,
});

test("the management team first, its lead managers at its head, then the advisers", () => {
  const { managers, advisers } = splitMembers([member(1, "manager"), member(2, "adviser"), member(3, "manager", true), member(4, "manager", true)]);
  assert.deepEqual(managers.map((m) => m.id), [3, 4, 1]);
  assert.deepEqual(advisers.map((m) => m.id), [2]);
  assert.deepEqual(splitMembers([member(1, "manager"), member(3, "manager")]).managers.map((m) => m.id), [1, 3]);
});

test("the advisers by organisation, in alphabetical order", () => {
  const groups = byOrganisation([member(1, "adviser", false, "Cabinet Martin"), member(2, "adviser", false, "Atelier"), member(3, "adviser", false, "Cabinet Martin")]);
  assert.deepEqual(groups.map((g) => [g.organisation, g.members.map((m) => m.id)]), [["Atelier", [2]], ["Cabinet Martin", [1, 3]]]);
});

test("a share class is shown as « Part A », without saying « Part » twice", () => {
  assert.equal(shareClassLabel({ name: "A" }), "Part A");
  assert.equal(shareClassLabel({ name: "I EUR" }), "Part I EUR");
  assert.equal(shareClassLabel({ name: "Part S" }), "Part S");
  assert.equal(shareClassLabel({ name: "part R" }), "part R");
});

test("a person is shown by name, or else by e-mail address", () => {
  assert.equal(personName({ name: "", email: "a@b.fr" }), "a@b.fr");
  assert.equal(personName(null), "—");
});
