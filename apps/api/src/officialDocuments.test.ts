import { test } from "node:test";
import assert from "node:assert/strict";
import { MAX_ITEMS, parseCategory, parseEdit, parsePublish } from "./officialDocuments.ts";

const error = (parsed: { ok: boolean; error?: string }) => (parsed.ok ? null : parsed.error);

test("publishing files: each one with its category, share class, title and date, or nothing (Autres, file name, today)", () => {
  assert.deepEqual(parsePublish({ items: [{ documentId: 4 }] }), {
    ok: true,
    value: [{ documentId: 4, categoryId: null, shareClassId: null, title: null, asOf: null }],
  });
  assert.deepEqual(parsePublish({ items: [{ documentId: 4, categoryId: 2, shareClassId: 31, title: "  DIC   part A ", asOf: "2026-11-01" }] }), {
    ok: true,
    value: [{ documentId: 4, categoryId: 2, shareClassId: 31, title: "DIC part A", asOf: "2026-11-01" }],
  });
  assert.equal(parsePublish({ items: [{ documentId: 4, title: "", asOf: "" }] }).ok, true);
});

test("publishing files: refused with the first thing that is wrong", () => {
  assert.equal(error(parsePublish({ items: [] })), "official_documents_count");
  assert.equal(error(parsePublish({ items: Array.from({ length: MAX_ITEMS + 1 }, (_, i) => ({ documentId: i + 1 })) })), "official_documents_count");
  assert.equal(error(parsePublish({})), "official_documents_count");
  assert.equal(error(parsePublish({ items: [{ documentId: "4" }] })), "invalid_official_file");
  assert.equal(error(parsePublish({ items: [{ documentId: 4 }, { documentId: 4 }] })), "invalid_official_file");
  assert.equal(error(parsePublish({ items: [{ documentId: 4, categoryId: 0 }] })), "invalid_document_category");
  assert.equal(error(parsePublish({ items: [{ documentId: 4, shareClassId: "A" }] })), "invalid_share_class");
  assert.equal(error(parsePublish({ items: [{ documentId: 4, title: "Deux\nlignes" }] })), "invalid_document_title");
  assert.equal(error(parsePublish({ items: [{ documentId: 4, title: "x".repeat(201) }] })), "invalid_document_title");
  assert.equal(error(parsePublish({ items: [{ documentId: 4, asOf: "31/10/2026" }] })), "invalid_document_date");
  assert.equal(error(parsePublish({ items: [{ documentId: 4, asOf: "2026-02-30" }] })), "invalid_document_date");
});

test("changing a document: only what is sent; a share class can be taken off", () => {
  assert.deepEqual(parseEdit({ categoryId: 3 }), { ok: true, value: { categoryId: 3 } });
  assert.deepEqual(parseEdit({ shareClassId: null, title: "Rapport 2026" }), { ok: true, value: { shareClassId: null, title: "Rapport 2026" } });
  assert.deepEqual(parseEdit({ asOf: "2026-06-30" }), { ok: true, value: { asOf: "2026-06-30" } });
  assert.equal(error(parseEdit({})), "invalid_request");
  assert.equal(error(parseEdit({ categoryId: null })), "invalid_document_category");
  assert.equal(error(parseEdit({ title: "" })), "invalid_document_title");
  assert.equal(error(parseEdit({ asOf: "demain" })), "invalid_document_date");
});

test("a category: a name on one line; a change sends the name, active, or both", () => {
  assert.deepEqual(parseCategory({ name: " Lettre  aux porteurs " }, true), { ok: true, value: { name: "Lettre aux porteurs" } });
  assert.deepEqual(parseCategory({ active: false }, false), { ok: true, value: { active: false } });
  assert.equal(error(parseCategory({ active: false }, true)), "invalid_category_name");
  assert.equal(error(parseCategory({ name: "x".repeat(101) }, true)), "invalid_category_name");
  assert.equal(error(parseCategory({ active: "non" }, false)), "invalid_request");
  assert.equal(error(parseCategory({}, false)), "invalid_request");
});
