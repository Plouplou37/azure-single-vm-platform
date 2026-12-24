// Live updates (Server-Sent Events): each signed-in page keeps one GET /api/stream open, and the
// API writes on it when something the person can see has changed, so the page reloads that part
// at once instead of waiting for a refresh.
//
// Only a hint goes down the stream ("request 8 changed"), never content: the page then asks the
// usual routes, which apply the access rules. Connections are kept in this process's memory: right
// with one API container (several would need to share the hints, e.g. through the events table).
import { currentAccess, seesEverything } from "./access.ts";
import type { Db } from "./db.ts";
import type { SessionUser } from "./sessions.ts";

// What a page can react to
export type Change = { type: "request"; id: number };

export type Listener = { user: SessionUser; send: (event: string, data: unknown) => void };

const MAX_PER_USER = 10; // tabs open at once by one person

export type Hub = {
  add(listener: Listener): (() => void) | null; // returns how to remove it; null when too many
  publish(db: Db, change: Change): Promise<void>;
  // To these people only, wherever they are on the site (their notification bell)
  sendTo(userIds: ReadonlySet<number>, event: string, data: unknown): void;
  count(): number;
};

export function createHub(): Hub {
  const listeners = new Set<Listener>();

  return {
    add(listener) {
      const mine = [...listeners].filter((l) => l.user.id === listener.user.id).length;
      if (mine >= MAX_PER_USER) return null;
      listeners.add(listener);
      return () => listeners.delete(listener);
    },

    // To everyone who sees the conseil now: administrators and auditors, and the people following
    // the range of one of its active funds, their account and organisation active (an organisation
    // deactivated keeps its people's range access). A connection whose session has ended since is
    // closed by the stream itself (routes/stream.ts).
    async publish(db, change) {
      if (listeners.size === 0) return;
      const rows = await db.rows<{ user_id: number }>(
        `SELECT fa.user_id FROM range_access fa JOIN funds f ON f.range_id = fa.range_id JOIN request_funds rf ON rf.fund_id = f.id
           JOIN users u ON u.id = fa.user_id LEFT JOIN organisations o ON o.id = u.organisation_id
          WHERE rf.request_id = ? AND f.active AND ${currentAccess("fa")} AND u.active AND (o.id IS NULL OR o.active)`,
        [change.id],
      );
      const members = new Set(rows.map((r) => Number(r.user_id)));
      for (const listener of listeners) {
        if (!seesEverything(listener.user) && !members.has(listener.user.id)) continue;
        try {
          listener.send(change.type, { id: change.id });
        } catch {
          listeners.delete(listener); // connection already gone
        }
      }
    },

    sendTo(userIds, event, data) {
      for (const listener of listeners) {
        if (!userIds.has(listener.user.id)) continue;
        try {
          listener.send(event, data);
        } catch {
          listeners.delete(listener);
        }
      }
    },

    count: () => listeners.size,
  };
}
