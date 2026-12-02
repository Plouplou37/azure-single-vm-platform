import { test } from "node:test";
import assert from "node:assert/strict";
import { errorMessage, GENERIC_ERROR } from "./messages.ts";

test("a known code gives its French sentence", () => {
  assert.match(errorMessage("invalid_code"), /Code incorrect/);
});

test("an unknown code or value gives the generic message, never the raw value", () => {
  assert.equal(errorMessage("<script>alert(1)</script>"), GENERIC_ERROR);
  assert.equal(errorMessage(undefined), GENERIC_ERROR);
  assert.equal(errorMessage({ error: "x" }), GENERIC_ERROR);
  assert.equal(errorMessage("toString"), GENERIC_ERROR);
});
