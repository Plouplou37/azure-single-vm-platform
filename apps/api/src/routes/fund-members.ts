// Who follows a range (« gamme ») of funds, and its lead managers, chosen by the platform
// administrators (routes/reference.ts). docs/roles-and-rights.md:
// - a person follows a range if their organisation is linked to it (range_organisations); their
//   side is their organisation's; no dates, no level: they act on their side, in every fund of the
//   range, until they stop;
// - following is a range_access row, which every visibility rule reads (access.ts): started today,
//   no end, level contributor; stopping ends it (last day yesterday, the row stays);
// - two lead managers at most, among the people following it on the manager side.
import { currentAccess, parisToday, unfinishedAccess, type Side } from "../access.ts";
import type { Db } from "../db.ts";

export type Followed = { email: string; organisationId: number; side: Side };

// Makes a user follow a range. In the caller's transaction; `record` writes the audit row.
// "following": they already do (nothing changes). Errors: not_found (no such range),
// invalid_user (not an active user with an organisation), organisation_not_linked.
export async function follow(
  t: Db,
  target: { rangeId: number; userId: number; addedBy: number },
  record: (followed: Followed) => Promise<void>,
): Promise<"done" | "following" | "not_found" | "invalid_user" | "organisation_not_linked"> {
  const today = parisToday();
  const [range] = await t.rows("SELECT id FROM fund_ranges WHERE id = ? AND archived_at IS NULL", [target.rangeId]);
  if (!range) return "not_found";
  const [user] = await t.rows<{ email: string; organisation_id: number | null; is_admin: number; is_auditor: number; active: number }>(
    "SELECT email, organisation_id, is_admin, is_auditor, active FROM users WHERE id = ?",
    [target.userId],
  );
  if (!user || user.organisation_id == null || user.is_admin || user.is_auditor || !user.active) return "invalid_user";
  const organisationId = Number(user.organisation_id);
  const [link] = await t.rows<{ side: Side }>("SELECT side FROM range_organisations WHERE range_id = ? AND organisation_id = ?", [
    target.rangeId,
    organisationId,
  ]);
  if (!link) return "organisation_not_linked";
  const [already] = await t.rows(
    `SELECT id FROM range_access WHERE range_id = ? AND user_id = ? AND ${unfinishedAccess("range_access", today)} FOR UPDATE`,
    [target.rangeId, target.userId],
  );
  if (already) return "following";
  await t.run("INSERT INTO range_access (range_id, user_id, side, level, starts_on, ends_on, added_by) VALUES (?, ?, ?, 'contributor', ?, NULL, ?)", [
    target.rangeId,
    target.userId,
    link.side,
    today,
    target.addedBy,
  ]);
  await record({ email: user.email, organisationId, side: link.side });
  return "done";
}

// Sets a range's lead managers (MAX_LEADS at most, parsed by funds.ts parseLeads): each one must
// follow it on the manager side, with an active account. In the caller's transaction; `record`
// writes the audit row with the e-mail addresses before and after. "same": nothing changed.
export async function setLeads(
  t: Db,
  rangeId: number,
  userIds: number[],
  record: (change: { before: string[]; after: string[] }) => Promise<void>,
): Promise<"done" | "same" | "invalid_lead_manager"> {
  // Everyone following it on the manager side, deactivated accounts included: one of them may still
  // hold a star, which must be removable like the others. Only an active account can be given one.
  const rows = await t.rows<{ id: number; user_id: number; is_lead: number; email: string; active: number }>(
    `SELECT ra.id, ra.user_id, ra.is_lead, u.email, u.active FROM range_access ra JOIN users u ON u.id = ra.user_id
      WHERE ra.range_id = ? AND ra.side = 'manager' AND ${currentAccess("ra")} FOR UPDATE`,
    [rangeId],
  );
  const eligible = rows.filter((r) => Number(r.active));
  const chosen = userIds.map((id) => eligible.find((r) => Number(r.user_id) === id));
  if (chosen.some((r) => !r)) return "invalid_lead_manager";
  const before = rows.filter((r) => Number(r.is_lead)).map((r) => r.email);
  const after = chosen.map((r) => r!.email);
  if ([...before].sort().join() === [...after].sort().join()) return "same";
  await t.run(`UPDATE range_access SET is_lead = FALSE WHERE range_id = ? AND is_lead AND ${unfinishedAccess("range_access")}`, [rangeId]);
  if (chosen.length > 0) {
    await t.run(`UPDATE range_access SET is_lead = TRUE WHERE id IN (${chosen.map(() => "?").join(", ")})`, chosen.map((r) => Number(r!.id)));
  }
  await record({ before, after });
  return "done";
}
