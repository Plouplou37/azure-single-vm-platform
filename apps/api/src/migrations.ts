// Migration files: migrations/001_create_users.sql, 002_..., applied once each, in order.
const MIGRATION_FILE = /^\d{3}_[a-z0-9_]+\.sql$/;

// A migration's SQL as it is run: {{audit_log}} becomes the audit table's real name (see audit.ts)
export function prepareMigration(sql: string, auditTableName: string): string {
  return sql.replaceAll("{{audit_log}}", auditTableName);
}

// The files still to apply, in order. Other files in the folder (README.md…) are ignored.
export function pendingMigrations(files: string[], applied: Iterable<string>): string[] {
  const done = new Set(applied);
  return files.filter((f) => MIGRATION_FILE.test(f) && !done.has(f)).sort();
}
