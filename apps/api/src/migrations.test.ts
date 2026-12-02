import { test } from "node:test";
import assert from "node:assert/strict";
import { readdir, readFile } from "node:fs/promises";
import { pendingMigrations } from "./migrations.ts";

// On the VM the audit table lives in another database (platform_audit): a migration that names it
// audit_log instead of {{audit_log}} works in dev and fails at deployment
test("every migration names the audit table {{audit_log}}", async () => {
  const folder = new URL("../migrations/", import.meta.url);
  for (const file of (await readdir(folder)).filter((f) => f.endsWith(".sql"))) {
    const sql = (await readFile(new URL(file, folder), "utf8"))
      .split("\n")
      .filter((line) => !line.trimStart().startsWith("--")) // comments may name it
      .join("\n");
    assert.doesNotMatch(sql.replaceAll("{{audit_log}}", ""), /\baudit_log\b/, `${file}: write {{audit_log}}, not audit_log`);
  }
});

// docs/database.md draws every table (one block "    name {" each): a table created by a
// migration and missing there, or drawn there and created by no migration, fails the build
test("the database document describes every table, and only those", async () => {
  const folder = new URL("../migrations/", import.meta.url);
  const created = new Set<string>(["schema_migrations"]); // created by migrate.ts itself
  for (const file of (await readdir(folder)).filter((f) => f.endsWith(".sql")).sort()) {
    const sql = (await readFile(new URL(file, folder), "utf8"))
      .split("\n")
      .filter((line) => !line.trimStart().startsWith("--"))
      .join("\n")
      .replaceAll("{{audit_log}}", "audit_log");
    for (const m of sql.matchAll(/CREATE TABLE (?:IF NOT EXISTS )?`?(\w+)`?/gi)) created.add(m[1]!);
    for (const m of sql.matchAll(/DROP TABLE (?:IF EXISTS )?`?(\w+)`?/gi)) created.delete(m[1]!);
  }
  const doc = await readFile(new URL("../../../docs/database.md", import.meta.url), "utf8");
  const drawn = new Set([...doc.matchAll(/^ {4}(\w+) \{\r?$/gm)].map((m) => m[1]!));
  assert.deepEqual([...created].filter((t) => !drawn.has(t)).sort(), [], "tables missing from docs/database.md");
  assert.deepEqual([...drawn].filter((t) => !created.has(t)).sort(), [], "tables drawn in docs/database.md that no migration creates");
});

test("applies the new files in order", () => {
  const files = ["002_documents.sql", "001_create_users.sql", "003_funds.sql"];
  assert.deepEqual(pendingMigrations(files, ["001_create_users.sql"]), ["002_documents.sql", "003_funds.sql"]);
});

// Branches developed at the same time take their own numbers: a gap is fine, and a file numbered
// below one already applied still runs when it arrives
test("applies a file numbered below one already applied", () => {
  const files = ["001_create_users.sql", "002_documents.sql", "005_funds.sql"];
  assert.deepEqual(pendingMigrations(files, ["001_create_users.sql", "005_funds.sql"]), ["002_documents.sql"]);
});

test("nothing to do when everything is applied", () => {
  assert.deepEqual(pendingMigrations(["001_create_users.sql"], ["001_create_users.sql"]), []);
});

test("ignores files that are not migrations", () => {
  const files = ["README.md", "001_create_users.sql", "draft.sql", "1_bad_name.sql"];
  assert.deepEqual(pendingMigrations(files, []), ["001_create_users.sql"]);
});
