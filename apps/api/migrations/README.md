# Migrations

SQL files applied in order by `src/migrate.ts`, once each, at every deployment and before the new version starts.

- Name: `001_create_users.sql`, `002_create_sessions.sql`… three digits, lower case, underscores. Other files in this folder (this README) are ignored.
- One change per file: MySQL cannot undo a `CREATE` or an `ALTER` that fails half-way. The exception: a few files hold several statements, each one safe to run again, so that a run stopped half-way is fixed by running the file again (013, 029, 035, 038, 057). Say so in the file's comment.
- Never edit a file already deployed, not even its comments: fix it with a new file.
- Every table ends with `ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci` (full Unicode, emoji included; case and accents ignored in comparisons). Files 001 to 009 still say utf8mb3: they are deployed, and 013 converted their tables.
- Stay compatible with the version still running: add a column now, remove the old one in a later release.
- A new table, a new foreign key or a removed table: update the diagrams of `docs/database.md` in the same branch. A test (`src/migrations.test.ts`) fails when a table is missing from it, or drawn there without existing. It checks table names only (`CREATE TABLE` and `DROP TABLE` in the files), not the links or the columns: those are yours to keep right.
- The audit table is written `{{audit_log}}`, never with a database name: `migrate.ts` replaces it with `platform_audit.audit_log` on the VM (`AUDIT_DATABASE`, a database where the API can only read and add rows) and with `audit_log` in the dev schema. The same test fails on a bare `audit_log` outside comment lines (a comment at the end of a SQL line counts as SQL).
- Branches developed at the same time take their own numbers. A gap is fine, and a file numbered below one already applied still runs when it arrives (`migrate.ts` applies every file not yet applied, in name order). So two such files must not depend on each other: their order can differ from one database to another.
- The dev database (`overlook_dev`) is shared by the team: never run `npm run migrate` with a migration of an unmerged branch without agreeing on it first.
