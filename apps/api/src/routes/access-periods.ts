// Ending range_access rows
// (someone stops following a range; the row stays, as history).
import { dayBefore, parisToday, unfinishedAccess, type Level, type Side } from "../access.ts";
import type { Db } from "../db.ts";

// A DATE column as YYYY-MM-DD (mysql2 gives a Date at midnight UTC, or a string)
export const dayText = (value: unknown): string => (value instanceof Date ? value.toISOString().slice(0, 10) : String(value).slice(0, 10));

// Ends every unfinished range access of an account (last day yesterday, the rows stay): when it
// leaves its organisation, is deactivated, or becomes an administrator. endedBy: null when done
// from the server.
// Returns how many were ended.
export async function endAllAccess(t: Db, userId: number, endedBy: number | null): Promise<number> {
  const today = parisToday();
  return t.run(`UPDATE range_access SET ends_on = ?, ended_by = ?, ended_at = UTC_TIMESTAMP() WHERE user_id = ? AND ${unfinishedAccess("range_access", today)}`, [
    dayBefore(today),
    endedBy,
    userId,
  ]);
}

// Ends the unfinished access of a person on a range (only on that side when side is given): its
// last day becomes yesterday, the row stays. In a transaction, then `record` writes the audit row
// with what the access was. false: no such access.
export async function endAccess(
  db: Db,
  target: { rangeId: number; userId: number; side: Side | null; endedBy: number },
  record: (t: Db, before: { email: string; side: Side; level: Level }) => Promise<void>,
): Promise<boolean> {
  const today = parisToday();
  return db.tx(async (t) => {
    const [before] = await t.rows<{ id: number; side: Side; level: Level; email: string }>(
      `SELECT ra.id, ra.side, ra.level, u.email FROM range_access ra JOIN users u ON u.id = ra.user_id
        WHERE ra.range_id = ? AND ra.user_id = ? AND ${unfinishedAccess("ra", today)} FOR UPDATE`,
      [target.rangeId, target.userId],
    );
    if (!before || (target.side !== null && before.side !== target.side)) return false;
    await t.run("UPDATE range_access SET ends_on = ?, ended_by = ?, ended_at = UTC_TIMESTAMP() WHERE id = ?", [
      dayBefore(today),
      target.endedBy,
      before.id,
    ]);
    await record(t, before);
    return true;
  });
}
