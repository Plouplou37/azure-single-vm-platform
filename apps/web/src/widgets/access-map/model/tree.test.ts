import { test } from "node:test";
import assert from "node:assert/strict";
import { allBranches, buildTree, layout, NODE_HEIGHT, search, visibleTree, type MapData } from "./tree.ts";

// SGP manages "test" (Bruno follows it and leads it); Cabinet Test advises "test" (Admin Test follows
// it) and "azer" (nobody follows it). Lucie, of SGP, follows "azer" from before the links.
const data: MapData = {
  today: "2026-11-12",
  organisations: [
    { id: 3, name: "Cabinet Test", type: "cgp", active: true },
    { id: 4, name: "SGP", type: "management_company", active: true },
  ],
  users: [
    { id: 7, name: "Bruno", email: "bruno@sgp.fr", organisationId: 4, active: true, isAdmin: false, isAuditor: false },
    { id: 8, name: "Lea_Test", email: "lea@example.com", organisationId: 3, active: true, isAdmin: false, isAuditor: false },
    { id: 9, name: "Admin Test", email: "admin.test@cabinet.fr", organisationId: 3, active: true, isAdmin: false, isAuditor: false },
    { id: 10, name: "Anne", email: "anne@plateforme.fr", organisationId: null, active: true, isAdmin: true, isAuditor: false },
    { id: 11, name: "Lucie", email: "lucie@sgp.fr", organisationId: 4, active: true, isAdmin: false, isAuditor: false },
  ],
  ranges: [
    {
      id: 5,
      name: "test",
      funds: [
        { id: 21, name: "Test Obligations", active: true, isins: ["FR0013370715"] },
        { id: 20, name: "Test Actions", active: true, isins: ["FR0010148007"] },
      ],
    },
    { id: 6, name: "azer", funds: [{ id: 22, name: "Azer", active: true, isins: [] }] },
  ],
  links: [
    { rangeId: 5, organisationId: 3, side: "adviser" },
    { rangeId: 5, organisationId: 4, side: "manager" },
    { rangeId: 6, organisationId: 3, side: "adviser" },
  ],
  accesses: [
    { accessId: 1, rangeId: 5, userId: 7, side: "manager", lead: true },
    { accessId: 2, rangeId: 5, userId: 9, side: "adviser", lead: false },
    { accessId: 3, rangeId: 6, userId: 11, side: "manager", lead: false },
  ],
};

test("by range: ranges, then their funds and their organisations (the manager first), then who follows them", () => {
  const root = buildTree(data, "funds");
  assert.deepEqual(root.children.map((f) => f.label), ["azer", "test"]);
  const test5 = root.children.find((f) => f.rangeId === 5)!;
  assert.equal(test5.detail, "2 fonds · 2 organisations · 2 personnes");
  assert.deepEqual(test5.children.map((c) => [c.kind, c.label, c.detail, c.side]), [
    ["fund", "Test Actions", "FR0010148007", undefined],
    ["fund", "Test Obligations", "FR0013370715", undefined],
    ["organisation", "SGP", "gestion · 1 personne", "manager"],
    ["organisation", "Cabinet Test", "conseil · 1 personne", "adviser"],
  ]);
  assert.deepEqual([test5.children[0]!.id, test5.children[0]!.fundId, test5.children[0]!.children.length], ["f5/d20", 20, 0]);
  const bruno = test5.children[2]!.children[0]!;
  assert.deepEqual([bruno.id, bruno.label, bruno.detail, bruno.flags.lead], ["f5/o4/u7", "Bruno", "gérant principal", true]);
  assert.equal(test5.children[3]!.children[0]!.detail, "conseiller");
});

test("a range with no fund is empty, not deactivated; one whose funds are all deactivated is", () => {
  const ranges = [
    { id: 7, name: "vide", funds: [] },
    { id: 8, name: "fermée", funds: [{ id: 30, name: "Ancien fonds", active: false, isins: [] }] },
  ];
  const root = buildTree({ ...data, ranges }, "funds");
  assert.deepEqual(root.children.map((r) => [r.label, r.flags.empty ?? false, r.flags.inactive ?? false]), [
    ["fermée", false, true],
    ["vide", true, false],
  ]);
  assert.equal(root.children[0]!.children[0]!.flags.inactive, true); // the fund itself
});

test("by range: someone following it outside its linked organisations is shown apart, to sort out", () => {
  const azer = buildTree(data, "funds").children.find((f) => f.rangeId === 6)!;
  assert.deepEqual(azer.children.filter((c) => c.kind === "organisation").map((o) => [o.label, o.count, o.flags.unlinked ?? false]), [
    ["Cabinet Test", 0, false],
    ["Hors organisation reliée", 1, true],
  ]);
  assert.deepEqual(azer.children.find((c) => c.flags.unlinked)!.children.map((p) => [p.label, p.flags.unlinked]), [["Lucie", true]]);
});

test("by organisation: people and their ranges; a user with no range is marked, an administrator is not", () => {
  const root = buildTree(data, "organisations");
  assert.deepEqual(root.children.map((o) => [o.label, o.detail]), [
    ["Cabinet Test", "2 comptes · 2 gammes"],
    ["SGP", "2 comptes · 1 gamme"],
    ["Sans organisation", "administrateurs et auditeurs"],
  ]);
  const cabinet = root.children[0]!;
  assert.deepEqual(cabinet.children.map((p) => [p.label, p.detail, p.flags.noFund]), [
    ["Admin Test", "1 gamme", false],
    ["Lea_Test", "aucune gamme", true],
  ]);
  const bruno = root.children[1]!.children[0]!;
  assert.deepEqual(bruno.children.map((f) => [f.label, f.detail, f.flags.lead]), [["test", "gérant principal", true]]);
  const anne = root.children[2]!.children[0]!;
  assert.deepEqual([anne.detail, anne.flags.noFund], ["administrateur", false]);
});

test("closed branches keep their node, not their children; the root is always open", () => {
  const root = buildTree(data, "funds");
  assert.equal(visibleTree(root, new Set()).children.every((f) => f.children.length === 0), true);
  const opened = visibleTree(root, new Set(["f5"]));
  assert.equal(opened.children.find((f) => f.id === "f5")!.children.length, 4); // two funds, two organisations
  assert.equal(opened.children.find((f) => f.id === "f5")!.children[0]!.children.length, 0);
  assert.ok(allBranches(root).has("f5/o3"));
});

test("a search opens the way to what it finds, accents and case ignored", () => {
  const root = buildTree(data, "funds");
  const { matches, open } = search(root, data, "ADMIN");
  assert.deepEqual([...matches], ["f5/o3/u9"]);
  assert.ok(open.has("f5") && open.has("f5/o3"));
  const isin = search(root, data, "fr0013370715"); // the ISIN of one of its share classes: that fund, its range opened
  assert.deepEqual([...isin.matches], ["f5/d21"]);
  assert.ok(isin.open.has("f5"));
  assert.deepEqual([...search(root, data, "obligations").matches], ["f5/d21"]); // a fund, by its name
  // By organisation the funds are not drawn: the range followed stands for them
  assert.deepEqual([...search(buildTree(data, "organisations"), data, "obligations").matches], ["o3/u9/f5", "o4/u7/f5"]);
  assert.deepEqual([...search(root, data, "lea@").matches], []); // follows no range
  assert.equal(search(buildTree(data, "organisations"), data, "lea@").matches.size, 1);
  assert.equal(search(root, data, "a").matches.size, 0); // too short
});

test("positions: left to right by depth, no two nodes of a column overlapping", () => {
  const full = buildTree(data, "funds");
  const placed = layout(visibleTree(full, allBranches(full)), full);
  const root = placed.find((p) => p.node.id === "root")!;
  const bruno = placed.find((p) => p.node.id === "f5/o4/u7")!;
  assert.ok(bruno.x > root.x);
  const columns = new Map<number, number[]>();
  for (const p of placed) columns.set(p.x, [...(columns.get(p.x) ?? []), p.y]);
  for (const ys of columns.values()) {
    const sorted = [...ys].sort((a, b) => a - b);
    for (let i = 1; i < sorted.length; i++) assert.ok(sorted[i]! - sorted[i - 1]! >= NODE_HEIGHT);
  }
  assert.equal(placed.find((p) => p.node.id === "f5")!.hasChildren, true);
  assert.equal(bruno.hasChildren, false);
});
