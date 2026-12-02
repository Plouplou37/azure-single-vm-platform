// Who sees which fund. The one rule of the platform: a user sees an item if they have a current
// access to its fund's range (« gamme »: following a range opens every fund of it); administrators
// and auditors see everything. Every query on fund data goes through these functions.
import type { Db } from "./db.ts";
import type { SessionUser } from "./sessions.ts";

export type Side = "adviser" | "manager";
export const SIDES: readonly Side[] = ["adviser", "manager"];

// range_access.level: always 'contributor' on the rows in force ('reader' only on old ended rows);
// never shown. Someone follows a range or not (docs/roles-and-rights.md).
export type Level = "reader" | "contributor";

// Sees every fund without being a member
export const seesEverything = (user: SessionUser): boolean => user.isAdmin || user.isAuditor;

// Today in Paris, YYYY-MM-DD: access periods are Paris days
export function parisToday(now = new Date()): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Paris", year: "numeric", month: "2-digit", day: "2-digit" }).format(now);
}

// The day before a YYYY-MM-DD date
export function dayBefore(day: string): string {
  const date = new Date(`${day}T12:00:00Z`);
  date.setUTCDate(date.getUTCDate() - 1);
  return date.toISOString().slice(0, 10);
}

const DAY = /^\d{4}-\d{2}-\d{2}$/;

// A real calendar day written YYYY-MM-DD, or null
export function dayOf(raw: unknown): string | null {
  if (typeof raw !== "string" || !DAY.test(raw)) return null;
  const date = new Date(`${raw}T12:00:00Z`);
  return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === raw ? raw : null;
}

// The condition "this range_access row is in force today", for a WHERE or a JOIN.
// The date is written into the SQL (it comes from parisToday, never from the browser): the
// condition can then sit anywhere in a query without shifting the "?" parameters.
export function currentAccess(alias: string, today = parisToday()): string {
  if (!/^[a-z_]+$/.test(alias)) throw new Error(`unexpected alias: ${alias}`);
  if (!DAY.test(today)) throw new Error(`unexpected date: ${today}`);
  return `(${alias}.starts_on <= '${today}' AND (${alias}.ends_on IS NULL OR ${alias}.ends_on >= '${today}'))`;
}

// The condition "this row is not over yet" (in force, or starting later): at most one such row
// per person and fund, kept so by the API.
export function unfinishedAccess(alias: string, today = parisToday()): string {
  if (!/^[a-z_]+$/.test(alias)) throw new Error(`unexpected alias: ${alias}`);
  if (!DAY.test(today)) throw new Error(`unexpected date: ${today}`);
  return `(${alias}.ends_on IS NULL OR ${alias}.ends_on >= '${today}')`;
}

// A condition to put in a WHERE clause, on the column that holds the fund id.
// Administrators and auditors: every fund. Users: the active funds of the ranges they have a
// current access to.
export function visibleFunds(user: SessionUser, fundColumn: string): { sql: string; params: unknown[] } {
  if (!/^[a-z_]+(\.[a-z_]+)?$/.test(fundColumn)) throw new Error(`unexpected column name: ${fundColumn}`);
  if (seesEverything(user)) return { sql: "TRUE", params: [] };
  return {
    sql: `${fundColumn} IN (SELECT f.id FROM funds f JOIN range_access fa ON fa.range_id = f.range_id
                              WHERE fa.user_id = ? AND f.active AND ${currentAccess("fa")})`,
    params: [user.id],
  };
}

// The same rule on a conseil (a requests row, alias): one conversation about one or more funds
// (request_funds); whoever sees one of them sees it. Drafts: checked by the caller (author only).
export function visibleRequests(user: SessionUser, alias = "r"): { sql: string; params: unknown[] } {
  if (!/^[a-z_]+$/.test(alias)) throw new Error(`unexpected alias: ${alias}`);
  if (seesEverything(user)) return { sql: "TRUE", params: [] };
  const funds = visibleFunds(user, "rf.fund_id");
  return { sql: `EXISTS (SELECT 1 FROM request_funds rf WHERE rf.request_id = ${alias}.id AND ${funds.sql})`, params: funds.params };
}

export type RangeRef = { id: number; name: string };
export type FundView = { id: number; name: string; active: boolean; range: RangeRef | null; side: Side | null; level: Level | null };

// One fund as the user may see it. fund: null if they cannot (no current access to its range, or
// fund deactivated). exists: whether the fund exists at all, to record a refused access; the answer
// to the browser is the same in both cases, so an id typed in the URL reveals nothing.
// side and level: the user's current access, null for an administrator or auditor who is not a member.
export async function fundAccess(db: Db, user: SessionUser, fundId: number): Promise<{ fund: FundView | null; exists: boolean }> {
  const [row] = await db.rows<{
    id: number;
    name: string;
    active: number;
    range_id: number | null;
    range_name: string | null;
    side: Side | null;
    level: Level | null;
  }>(
    `SELECT f.id, f.name, f.active, f.range_id, fr.name AS range_name, fa.side, fa.level
       FROM funds f LEFT JOIN fund_ranges fr ON fr.id = f.range_id
       LEFT JOIN range_access fa ON fa.range_id = f.range_id AND fa.user_id = ? AND ${currentAccess("fa")}
      WHERE f.id = ?`,
    [user.id, fundId],
  );
  if (!row) return { fund: null, exists: false };
  if (!seesEverything(user) && (!row.side || !row.active)) return { fund: null, exists: true };
  return {
    fund: {
      id: Number(row.id),
      name: row.name,
      active: Boolean(row.active),
      range: row.range_id == null ? null : { id: Number(row.range_id), name: String(row.range_name ?? "") },
      side: row.side ?? null,
      level: row.level ?? null,
    },
    exists: true,
  };
}

export async function fundForUser(db: Db, user: SessionUser, fundId: number): Promise<FundView | null> {
  return (await fundAccess(db, user, fundId)).fund;
}

// --- A fund's official documents (docs/roles-and-rights.md)

export type OfficialRights = {
  fund: FundView | null; // null: the user cannot see the fund (exists: whether it exists, to record the attempt)
  exists: boolean;
  canDeposit: boolean; // deposit, replace, archive, change title, date, share class: the managers following it
  canOrganise: boolean; // its categories, moving documents: its lead managers, and the administrators
  seesArchived: boolean; // the documents no longer in force: managers, administrators, auditors
};

// What a user may do with a fund's official documents. The ones in force: whoever sees the fund.
export async function officialDocumentRights(db: Db, user: SessionUser, fundId: number): Promise<OfficialRights> {
  const { fund, exists } = await fundAccess(db, user, fundId);
  if (!fund) return { fund: null, exists, canDeposit: false, canOrganise: false, seesArchived: false };
  const manager = fund.active && fund.side === "manager" && fund.level === "contributor";
  let lead = false;
  if (manager) {
    const [row] = await db.rows<{ is_lead: number }>(
      `SELECT fa.is_lead FROM range_access fa JOIN funds f ON f.range_id = fa.range_id
        WHERE f.id = ? AND fa.user_id = ? AND fa.side = 'manager' AND ${currentAccess("fa")}`,
      [fundId, user.id],
    );
    lead = Boolean(Number(row?.is_lead ?? 0));
  }
  return { fund, exists, canDeposit: manager, canOrganise: user.isAdmin || (manager && lead), seesArchived: seesEverything(user) || fund.side === "manager" };
}

// The same rule as a condition on an official_documents row (alias), for lists across funds
// (search): those in force for whoever sees the fund; the archived ones for its managers too.
export function visibleOfficialDocuments(user: SessionUser, alias = "od"): { sql: string; params: unknown[] } {
  if (!/^[a-z_]+$/.test(alias)) throw new Error(`unexpected alias: ${alias}`);
  if (seesEverything(user)) return { sql: "TRUE", params: [] };
  const funds = visibleFunds(user, `${alias}.fund_id`);
  return {
    sql: `(${funds.sql} AND (${alias}.archived_at IS NULL OR EXISTS (SELECT 1 FROM range_access fm JOIN funds fmf ON fmf.range_id = fm.range_id
                 WHERE fmf.id = ${alias}.fund_id AND fm.user_id = ? AND fm.side = 'manager' AND ${currentAccess("fm")})))`,
    params: [...funds.params, user.id],
  };
}

// --- Publications: same rule, applied to their target

// "A current access to an active fund": for the publications meant for everyone
const hasFund = (userColumn: string) =>
  `EXISTS (SELECT 1 FROM range_access fa JOIN funds f ON f.range_id = fa.range_id
            WHERE fa.user_id = ${userColumn} AND f.active AND ${currentAccess("fa")})`;

// A condition to put in a WHERE clause on a publications row (alias). Administrators and auditors:
// every publication. Others: their own (drafts included), and the published ones whose target
// includes them today: everyone with a fund, their organisation, or a fund they have a current
// access to. Someone who joins a fund later sees its past publications; someone who leaves it no
// longer does, like the rest of the fund.
export function visiblePublications(user: SessionUser, alias = "p"): { sql: string; params: unknown[] } {
  if (!/^[a-z_]+$/.test(alias)) throw new Error(`unexpected alias: ${alias}`);
  if (seesEverything(user)) return { sql: "TRUE", params: [] };
  const funds = visibleFunds(user, "pf.fund_id");
  return {
    sql: `(${alias}.author_id = ? OR (${alias}.status = 'published' AND (
             (${alias}.target = 'all' AND ${hasFund("?")})
             OR (${alias}.target = 'organisation' AND ${alias}.organisation_id = ?)
             OR (${alias}.target = 'funds' AND EXISTS (SELECT 1 FROM publication_funds pf
                                                       WHERE pf.publication_id = ${alias}.id AND ${funds.sql})))))`,
    params: [user.id, user.id, user.organisationId ?? 0, ...funds.params],
  };
}

// Whether the user may see this publication
export async function publicationForUser(db: Db, user: SessionUser, publicationId: number): Promise<boolean> {
  const visible = visiblePublications(user);
  const rows = await db.rows(`SELECT p.id FROM publications p WHERE p.id = ? AND ${visible.sql}`, [publicationId, ...visible.params]);
  return rows.length === 1;
}

export type PublicationTarget = { target: "all" | "organisation" | "funds"; organisationId: number | null; fundIds: number[] };

// Who a target reaches today: the activated accounts, active and in an active organisation (or
// none), the author apart. Administrators and auditors see everything anyway: they are not
// recipients. Used for the preview and for the list written when it is published.
export async function publicationAudience(db: Db, target: PublicationTarget, authorId: number): Promise<number[]> {
  const where = [
    "u.active",
    "(o.id IS NULL OR o.active)",
    "u.password_hash IS NOT NULL",
    "NOT u.is_admin",
    "NOT u.is_auditor",
    "u.id <> ?",
  ];
  const params: unknown[] = [authorId];
  if (target.target === "all") where.push(hasFund("u.id"));
  else if (target.target === "organisation") {
    where.push("u.organisation_id = ?");
    params.push(target.organisationId ?? 0);
  } else {
    if (target.fundIds.length === 0) return [];
    where.push(`EXISTS (SELECT 1 FROM range_access fa JOIN funds f ON f.range_id = fa.range_id
                        WHERE fa.user_id = u.id AND f.active AND ${currentAccess("fa")}
                          AND f.id IN (${target.fundIds.map(() => "?").join(", ")}))`);
    params.push(...target.fundIds);
  }
  const rows = await db.rows<{ id: number }>(
    `SELECT u.id FROM users u LEFT JOIN organisations o ON o.id = u.organisation_id WHERE ${where.join(" AND ")} ORDER BY u.id`,
    params,
  );
  return rows.map((r) => Number(r.id));
}

// The funds a publisher may target: those of the ranges they follow today on the manager side.
// Administrators: every active fund.
export async function publishableFunds(db: Db, user: SessionUser): Promise<{ id: number; name: string }[]> {
  const rows = user.isAdmin
    ? await db.rows<{ id: number; name: string }>("SELECT f.id, f.name FROM funds f WHERE f.active ORDER BY f.name")
    : await db.rows<{ id: number; name: string }>(
        `SELECT f.id, f.name FROM funds f JOIN range_access fa ON fa.range_id = f.range_id
          WHERE f.active AND fa.user_id = ? AND fa.side = 'manager' AND fa.level = 'contributor' AND ${currentAccess("fa")}
          ORDER BY f.name`,
        [user.id],
      );
  return rows.map((r) => ({ id: Number(r.id), name: r.name }));
}
