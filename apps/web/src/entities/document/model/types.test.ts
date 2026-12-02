import { test } from "node:test";
import assert from "node:assert/strict";
import { documentKind, fileProblem, formatSize, isPreviewable } from "./types.ts";

test("a preview: PDF and images only, and not too heavy", () => {
  assert.equal(isPreviewable({ contentType: "application/pdf", size: 1_000_000 }), true);
  assert.equal(isPreviewable({ contentType: "image/png", size: 10 }), true);
  assert.equal(isPreviewable({ contentType: "application/vnd.openxmlformats-officedocument.wordprocessingml.document", size: 10 }), false);
  assert.equal(isPreviewable({ contentType: "application/pdf", size: 40 * 1024 * 1024 }), false);
});

test("what kind of file it is, in a word", () => {
  assert.equal(documentKind("application/pdf"), "PDF");
  assert.equal(documentKind("application/vnd.openxmlformats-officedocument.wordprocessingml.document"), "Word");
  assert.equal(documentKind("application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"), "Excel");
  assert.equal(documentKind("image/png"), "Image");
  assert.equal(documentKind("application/octet-stream"), "Fichier");
});

test("sizes and upload rules, as the API applies them", () => {
  assert.equal(formatSize(340 * 1024), "340 Ko");
  assert.equal(formatSize(1.2 * 1024 * 1024), "1,2 Mo");
  assert.equal(fileProblem({ name: "note.pdf", size: 10 }), null);
  assert.match(fileProblem({ name: "outil.exe", size: 10 }) ?? "", /Format non accepté/);
  assert.equal(fileProblem({ name: "vide.pdf", size: 0 }), "Fichier vide.");
});
