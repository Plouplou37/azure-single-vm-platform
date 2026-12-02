// Applies the migrations not yet run. Launched by deploy.sh before the new version starts,
// with the migrate account (the only one allowed to change tables):
//   node dist/migrate.js        (DATABASE_URL=mysql://migrate:...@mysql:3306/platform)
// MySQL cannot undo a CREATE or ALTER: each file makes one change, and a failed
// migration is fixed by a new file, never by editing one already applied.
import { readdir, readFile } from "node:fs/promises";
import mysql, { type RowDataPacket } from "mysql2/promise";
import { auditTable } from "./audit.ts";
import { pendingMigrations, prepareMigration } from "./migrations.ts";

const folder = new URL("../migrations/", import.meta.url); // apps/api/migrations, in dev and in the image

const databaseUrl = process.env.DATABASE_URL;
if (!databaseUrl) {
  console.error("DATABASE_URL is missing");
  process.exit(1);
}

// multipleStatements: a migration file may hold several statements (a table and its indexes)
const db = await mysql.createConnection({ uri: databaseUrl, multipleStatements: true, timezone: "Z" });

try {
  // One run at a time, even if two deployments overlap
  const [[lock]] = await db.query<RowDataPacket[]>("SELECT GET_LOCK('migrations', 60) AS ok");
  if (lock?.ok !== 1) throw new Error("Another migration run is in progress");

  await db.query(`
    CREATE TABLE IF NOT EXISTS schema_migrations (
      version    VARCHAR(255) PRIMARY KEY,
      applied_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci`);

  const [rows] = await db.query<RowDataPacket[]>("SELECT version FROM schema_migrations");
  const todo = pendingMigrations(
    await readdir(folder),
    rows.map((r) => String(r.version)),
  );

  for (const file of todo) {
    console.log(`Migration ${file}`);
    await db.query(prepareMigration(await readFile(new URL(file, folder), "utf8"), auditTable(process.env.AUDIT_DATABASE)));
    await db.execute("INSERT INTO schema_migrations (version) VALUES (?)", [file]);
  }
  console.log(todo.length ? `${todo.length} migration(s) applied` : "Database up to date");
} finally {
  await db.end();
}
