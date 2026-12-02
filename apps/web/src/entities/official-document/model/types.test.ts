import { test } from "node:test";
import assert from "node:assert/strict";
import {
  filterList,
  foldersOf,
  latest,
  listOf,
  NEWEST_FIRST,
  NO_FILTERS,
  shareClassText,
  titleFromFileName,
  type DocumentCategory,
  type OfficialDocument,
} from "./types.ts";

const category = (id: number, name: string, active = true): DocumentCategory => ({ id, name, own: false, active, isDefault: name === "Autres" });
const doc = (id: number, categoryId: number, createdAt: string, archivedAt: string | null = null): OfficialDocument => ({
  id,
  documentId: id + 100,
  categoryId,
  shareClassId: null,
  title: `D${id}`,
  asOf: "2026-11-01",
  replacesId: null,
  fileName: `d${id}.pdf`,
  contentType: "application/pdf",
  size: 1000,
  createdAt,
  createdBy: null,
  archivedAt,
  archivedBy: null,
});

const categories = [category(1, "Prospectus"), category(2, "DIC PRIIPs (KID)"), category(3, "Ancienne", false), category(7, "Autres")];

test("the folders: every active category, empty ones included; an inactive one while it holds documents in force", () => {
  const documents = [doc(10, 2, "2026-11-02"), doc(11, 3, "2026-01-01"), doc(12, 2, "2026-11-01"), doc(13, 1, "2026-10-01", "2026-11-01")];
  assert.deepEqual(
    foldersOf(categories, documents).map((f) => [f.category.name, f.count]),
    [
      ["Prospectus", 0], // its only document is archived
      ["DIC PRIIPs (KID)", 2],
      ["Ancienne", 1], // inactive, but holds a document: still shown
      ["Autres", 0],
    ],
  );
  assert.deepEqual(
    foldersOf(categories, [doc(13, 1, "2026-10-01", "2026-11-01")]).map((f) => f.category.name),
    ["Prospectus", "DIC PRIIPs (KID)", "Autres"],
  );
});

test("the list: a folder's documents in force, or the archives; newest first unless a column says otherwise", () => {
  const named = (id: number, categoryId: number, title: string, asOf: string, archivedAt: string | null = null) => ({
    ...doc(id, categoryId, "2026-11-01", archivedAt),
    title,
    asOf,
  });
  const documents = [
    named(1, 2, "KID part B", "2026-11-10"),
    named(2, 1, "Prospectus", "2026-11-12"),
    named(3, 2, "KID part A", "2026-11-10"),
    named(4, 2, "KID 2025", "2025-11-10", "2026-11-10"),
  ];
  const ids = (list: OfficialDocument[]) => list.map((d) => d.id);
  assert.deepEqual(ids(listOf(documents, "all", "", NEWEST_FIRST)), [2, 1, 3]); // equals keep the order given
  assert.deepEqual(ids(listOf(documents, 2, "", NEWEST_FIRST)), [1, 3]);
  assert.deepEqual(ids(listOf(documents, "archives", "", NEWEST_FIRST)), [4]);
  assert.deepEqual(ids(listOf(documents, "all", "", { key: "title", descending: false })), [3, 1, 2]);
  // A search looks in every folder, accents and case ignored, in the title and the file name
  assert.deepEqual(ids(listOf(documents, 1, "kid PART", NEWEST_FIRST)), [1, 3]);
  assert.deepEqual(ids(listOf(documents, "all", "PROSPÉCTUS", NEWEST_FIRST)), [2]);
  assert.deepEqual(ids(listOf(documents, "all", "d4.pdf", NEWEST_FIRST)), []); // archived: only in the archives
  assert.deepEqual(ids(listOf(documents, "archives", "d4", NEWEST_FIRST)), [4]);
});

test("the column filters: the values kept for each column; none, everything", () => {
  const documents = [
    { ...doc(1, 1, "2026-11-01"), shareClassId: 31 },
    { ...doc(2, 2, "2026-11-01"), shareClassId: 32 },
    doc(3, 2, "2026-11-01"), // all share classes
  ];
  const ids = (list: OfficialDocument[]) => list.map((d) => d.id);
  assert.deepEqual(ids(filterList(documents, NO_FILTERS)), [1, 2, 3]);
  assert.deepEqual(ids(filterList(documents, { categories: [2], shareClasses: null })), [2, 3]);
  assert.deepEqual(ids(filterList(documents, { categories: null, shareClasses: [31, null] })), [1, 3]);
  assert.deepEqual(ids(filterList(documents, { categories: [2], shareClasses: [31] })), []);
});

test("the latest documents in force, all categories together", () => {
  const documents = [doc(10, 2, "2026-11-02"), doc(11, 1, "2026-11-05", "2026-11-06"), doc(12, 1, "2026-11-04"), doc(13, 7, "2026-11-03")];
  assert.deepEqual(latest(documents, 2).map((d) => d.id), [12, 13]);
});

test("a share class in words, and a title from a file name", () => {
  const classes = [{ id: 31, name: "A", isin: "FR0010148007", active: true }];
  assert.equal(shareClassText(classes, 31), "Part A · FR0010148007");
  assert.equal(shareClassText(classes, null), null);
  assert.equal(titleFromFileName("kid-priips-partA.pdf"), "kid-priips-partA");
  assert.equal(titleFromFileName("Rapport annuel 2025.docx"), "Rapport annuel 2025");
});
