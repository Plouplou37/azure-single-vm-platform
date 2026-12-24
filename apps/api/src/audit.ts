// The audit trail: one row per action, never changed or deleted.
// Written in the same transaction as the change it records: no change without its trace.
import type { Db } from "./db.ts";
import { roleOf } from "./sessions.ts";

// Where the table lives. On the VM, AUDIT_DATABASE=platform_audit: a separate database where the
// API's MySQL account can only read and add rows. Without it (dev), the table is in the main schema.
export function auditTable(database: string | undefined): string {
  if (!database) return "audit_log";
  if (!/^[a-z0-9_]+$/.test(database)) throw new Error("AUDIT_DATABASE: lower-case letters, digits and _ only");
  return `\`${database}\`.audit_log`;
}

const TABLE = auditTable(process.env.AUDIT_DATABASE);

// role: admin, auditor or user, at the time of the action (org_admin in older entries)
export type Actor = { id: number; email: string; role?: string | undefined } | null;

export type Outcome = "ok" | "denied" | "blocked" | "failed";
export const OUTCOMES: readonly Outcome[] = ["ok", "denied", "blocked", "failed"];

export type AuditEntry = {
  action: string; // area.verb, e.g. fund.access_granted
  outcome?: Outcome | undefined; // ok when not given
  actor: Actor;
  ip?: string | undefined;
  object?: { type: string; id: number } | undefined;
  fundId?: number | null | undefined;
  detail?: Record<string, unknown> | undefined; // before / after values, or context
};

// The account behind an id, for entries written before anyone is signed in (sign-in, activation)
export async function actorById(db: Db, userId: number): Promise<Actor> {
  const [row] = await db.rows<{ email: string; is_admin: number; is_auditor: number }>(
    "SELECT email, is_admin, is_auditor FROM users WHERE id = ?",
    [userId],
  );
  const role = row ? roleOf({ isAdmin: Boolean(row.is_admin), isAuditor: Boolean(row.is_auditor) }) : undefined;
  return { id: userId, email: row?.email ?? "", role };
}

export async function audit(db: Db, entry: AuditEntry): Promise<void> {
  await db.run(
    `INSERT INTO ${TABLE} (user_id, user_email, action, object_type, object_id, fund_id, detail, ip, outcome, user_role)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      entry.actor?.id ?? null,
      entry.actor?.email ?? null,
      entry.action,
      entry.object?.type ?? null,
      entry.object?.id ?? null,
      entry.fundId ?? null,
      entry.detail === undefined ? null : JSON.stringify(entry.detail),
      entry.ip ?? null,
      entry.outcome ?? "ok",
      entry.actor?.role ?? null,
    ],
  );
}

export type AuditRow = {
  id: number;
  createdAt: string;
  userId: number | null;
  userEmail: string | null;
  userRole: string | null;
  action: string;
  outcome: Outcome;
  objectType: string | null;
  objectId: number | null;
  fundId: number | null;
  detail: unknown;
  ip: string | null;
};

// Each list: any of its values (a spreadsheet's column filter); empty or absent: no filter
export type AuditFilter = {
  userIds?: number[];
  fundIds?: number[];
  actions?: string[]; // prefixes: "fund." = every fund action
  outcomes?: Outcome[];
  before?: number | null; // id: rows older than this one
  from?: string; // YYYY-MM-DD, UTC, included
  to?: string; // YYYY-MM-DD, UTC, included
};

const marks = (n: number) => Array.from({ length: n }, () => "?").join(", ");

// Newest first. "before": the smallest id of the previous page, to read further back.
export async function readAudit(db: Db, filter: AuditFilter, max: number): Promise<AuditRow[]> {
  const where: string[] = [];
  const params: unknown[] = [];
  const add = (condition: string, ...values: unknown[]) => {
    where.push(condition);
    params.push(...values);
  };
  if (filter.userIds?.length) add(`user_id IN (${marks(filter.userIds.length)})`, ...filter.userIds);
  if (filter.fundIds?.length) add(`fund_id IN (${marks(filter.fundIds.length)})`, ...filter.fundIds);
  if (filter.actions?.length) {
    add(`(${filter.actions.map(() => "action LIKE ?").join(" OR ")})`, ...filter.actions.map((a) => `${a.replace(/[%_\\]/g, "\\$&")}%`));
  }
  if (filter.outcomes?.length) add(`outcome IN (${marks(filter.outcomes.length)})`, ...filter.outcomes);
  if (filter.before) add("id < ?", filter.before);
  if (filter.from) add("created_at >= ?", `${filter.from} 00:00:00`);
  if (filter.to) add("created_at < ? + INTERVAL 1 DAY", `${filter.to} 00:00:00`);

  const rows = await db.rows<Record<string, unknown>>(
    `SELECT id, created_at, user_id, user_email, user_role, action, outcome, object_type, object_id, fund_id, detail, ip
       FROM ${TABLE} ${where.length ? `WHERE ${where.join(" AND ")}` : ""}
      ORDER BY id DESC LIMIT ${Math.trunc(max)}`,
    params,
  );
  return rows.map((r) => ({
    id: Number(r.id),
    createdAt: r.created_at instanceof Date ? r.created_at.toISOString() : String(r.created_at),
    userId: r.user_id == null ? null : Number(r.user_id),
    userEmail: (r.user_email as string | null) ?? null,
    userRole: (r.user_role as string | null) ?? null,
    action: String(r.action),
    outcome: (r.outcome as Outcome | undefined) ?? "ok",
    objectType: (r.object_type as string | null) ?? null,
    objectId: r.object_id == null ? null : Number(r.object_id),
    fundId: r.fund_id == null ? null : Number(r.fund_id),
    detail: typeof r.detail === "string" ? JSON.parse(r.detail) : (r.detail ?? null),
    ip: (r.ip as string | null) ?? null,
  }));
}

// CSV for compliance (opens in Excel: ; separator, UTF-8 BOM). A cell starting with = + - @ would
// be run as a formula by Excel: it gets a leading quote.
export function auditCsv(rows: AuditRow[]): string {
  const cell = (value: unknown) => {
    let text = value == null ? "" : typeof value === "object" ? JSON.stringify(value) : String(value);
    if (/^[=+\-@\t\r]/.test(text)) text = `'${text}`;
    return /[";\n\r]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
  };
  const header = ["id", "date_utc", "user_id", "user_email", "action", "object_type", "object_id", "fund_id", "detail", "ip", "outcome", "user_role"];
  const lines = rows.map((r) =>
    [r.id, r.createdAt, r.userId, r.userEmail, r.action, r.objectType, r.objectId, r.fundId, r.detail, r.ip, r.outcome, r.userRole]
      .map(cell)
      .join(";"),
  );
  return `﻿${[header.join(";"), ...lines].join("\r\n")}\r\n`;
}
