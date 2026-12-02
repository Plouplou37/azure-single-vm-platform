import { test } from "node:test";
import assert from "node:assert/strict";
import { likePattern, searchText } from "./search.ts";

test("the text searched: trimmed, spaces collapsed, 2 to 100 characters", () => {
  assert.equal(searchText("  Fonds   Atlas "), "Fonds Atlas");
  assert.equal(searchText("FR"), "FR");
  assert.equal(searchText(" a "), null);
  assert.equal(searchText(""), null);
  assert.equal(searchText(undefined), null);
  assert.equal(searchText(["FR0010"]), null); // ?q=a&q=b gives an array
  assert.equal(searchText("x".repeat(150))?.length, 100);
});

test("the LIKE pattern: anywhere, with % _ and \\ searched as typed", () => {
  assert.equal(likePattern("Atlas"), "%Atlas%");
  assert.equal(likePattern("50%"), "%50\\%%");
  assert.equal(likePattern("part_A"), "%part\\_A%");
  assert.equal(likePattern("a\\b"), "%a\\\\b%");
});
