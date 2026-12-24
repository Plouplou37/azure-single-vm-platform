import { test } from "node:test";
import assert from "node:assert/strict";
import { roleBadge } from "./types.ts";

test("the badge says the type of account, nothing for a user", () => {
  assert.equal(roleBadge({ isAdmin: true, isAuditor: false }), "Administrateur");
  assert.equal(roleBadge({ isAdmin: false, isAuditor: true }), "Auditeur");
  assert.equal(roleBadge({ isAdmin: false, isAuditor: false }), null);
});
