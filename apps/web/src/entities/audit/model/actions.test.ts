import { test } from "node:test";
import assert from "node:assert/strict";
import { actionLabel, describeDetail } from "./actions.ts";

test("a known action reads in French, an unknown one shows its code", () => {
  assert.equal(actionLabel("fund.access_granted"), "Accès au fonds ajouté");
  assert.equal(actionLabel("publication.published"), "Publication publiée");
  assert.equal(actionLabel("publication.released"), "publication.released");
  assert.equal(actionLabel("toString"), "toString");
});

test("detail: before → after, plus the other fields", () => {
  assert.equal(describeDetail({ email: "a@b.fr", before: "adviser", after: "manager" }), "email: a@b.fr · adviser → manager");
  assert.equal(describeDetail({ before: { name: "A" }, after: { name: "B" } }), '{"name":"A"} → {"name":"B"}');
  assert.equal(describeDetail({ reason: "wrong_password" }), "reason: wrong_password");
  assert.equal(describeDetail(null), "");
});
