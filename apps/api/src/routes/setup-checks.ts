// GET /api/admin/setup: what is left to set up (setupChecks.ts), for the administrators' home page.
// Mounted behind adminOnly (app.ts). Reads only: each point is fixed on its own admin page.
import { Router } from "express";
import { currentAccess } from "../access.ts";
import type { Db } from "../db.ts";
import { rangeChecks, type NamedRow, type UnfollowedRow } from "../setupChecks.ts";
import { iso } from "../values.ts";
import { unavailable } from "./helpers.ts";

const LIMIT = 200; // per list: far more than is ever left to set up at once

export function setupCheckRoutes(db: Db | null): Router {
  const router = Router();

  router.get("/setup", async (_req, res) => {
    if (!db) return unavailable(res);
    // Range fr has an active fund: an empty range, or one of deactivated funds only, needs nothing
    const inUse = "EXISTS (SELECT 1 FROM funds f WHERE f.range_id = fr.id AND f.active)";
    // An active management company is linked to manage range fr
    const managed = `EXISTS (SELECT 1 FROM range_organisations ro JOIN organisations o ON o.id = ro.organisation_id AND o.active
                              WHERE ro.range_id = fr.id AND ro.side = 'manager')`;
    // Someone (an active account) follows range fr on the manager side; `lead`: as a lead manager
    const managerFollower = (lead: boolean) =>
      `EXISTS (SELECT 1 FROM range_access ra JOIN users u ON u.id = ra.user_id AND u.active
                WHERE ra.range_id = fr.id AND ra.side = 'manager'${lead ? " AND ra.is_lead" : ""} AND ${currentAccess("ra")})`;

    const [noManager, noLead, unfollowed, noRange, accounts] = await Promise.all([
      db.rows<NamedRow>(`SELECT fr.id, fr.name FROM fund_ranges fr WHERE ${inUse} AND NOT ${managed} ORDER BY fr.name LIMIT ${LIMIT}`),
      // Nobody follows it on the manager side: not here, the organisation shows below as followed by nobody
      db.rows<NamedRow>(
        `SELECT fr.id, fr.name FROM fund_ranges fr
          WHERE ${inUse} AND ${managed} AND ${managerFollower(false)} AND NOT ${managerFollower(true)}
          ORDER BY fr.name LIMIT ${LIMIT}`,
      ),
      db.rows<UnfollowedRow>(
        `SELECT fr.id AS range_id, fr.name AS range_name, o.id AS organisation_id, o.name AS organisation_name, ro.side
           FROM range_organisations ro
           JOIN fund_ranges fr ON fr.id = ro.range_id
           JOIN organisations o ON o.id = ro.organisation_id AND o.active
          WHERE ${inUse}
            AND NOT EXISTS (SELECT 1 FROM range_access ra JOIN users u ON u.id = ra.user_id AND u.active AND u.organisation_id = o.id
                             WHERE ra.range_id = fr.id AND ${currentAccess("ra")})
          ORDER BY fr.name, ro.side = 'adviser', o.name
          LIMIT ${LIMIT}`,
      ),
      // In no range (created by the version before ranges): nobody but the administrators sees it
      db.rows<NamedRow>(`SELECT f.id, f.name FROM funds f WHERE f.active AND f.range_id IS NULL ORDER BY f.name LIMIT ${LIMIT}`),
      // Invited, not activated yet; the link expired: a new one is needed
      db.rows<{ id: number; email: string; name: string; organisation: string | null; created_at: Date | string; link_expired: number }>(
        `SELECT u.id, u.email, u.name, o.name AS organisation, u.created_at,
                NOT EXISTS (SELECT 1 FROM account_tokens t
                             WHERE t.user_id = u.id AND t.purpose = 'setup' AND t.used_at IS NULL AND t.expires_at > UTC_TIMESTAMP()) AS link_expired
           FROM users u LEFT JOIN organisations o ON o.id = u.organisation_id
          WHERE u.active AND (u.password_hash IS NULL OR u.totp_secret IS NULL) AND (o.id IS NULL OR o.active)
          ORDER BY u.created_at LIMIT ${LIMIT}`,
      ),
    ]);

    res.json({
      ranges: rangeChecks(noManager, noLead, unfollowed),
      fundsWithoutRange: noRange.map((f) => ({ id: Number(f.id), name: f.name })),
      accounts: accounts.map((a) => ({
        id: Number(a.id),
        email: a.email,
        name: a.name,
        organisation: a.organisation ?? null,
        invitedAt: iso(a.created_at),
        linkExpired: Boolean(Number(a.link_expired)),
      })),
    });
  });

  return router;
}
