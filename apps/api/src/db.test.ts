import { test } from "node:test";
import assert from "node:assert/strict";
import { POOL } from "./db.ts";

// MySQL's max_prepared_stmt_count (16382 by default) counts every open statement of the server:
// the API's whole pool keeps well under half of it, and migrate, backup and the restore test fit
test("the pool's prepared statements stay far below MySQL's limit for the whole server", () => {
  assert.ok(POOL.connectionLimit * POOL.maxPreparedStatements <= 16382 / 2);
});
