// The audit trail, for administrators and auditors (compliance), mounted behind adminOnly in app.ts:
// read it page by page, and export it as CSV. Exporting is itself recorded.
import { Router, type Request } from "express";
import { audit, auditCsv, OUTCOMES, readAudit, type AuditFilter, type Outcome } from "../audit.ts";
import type { Db } from "../db.ts";
import { actorOf, fail, idOf, idValuesOf, ipOf, unavailable, valuesOf } from "./helpers.ts";

const PAGE = 100;
const EXPORT_MAX = 100_000;
const DATE = /^\d{4}-\d{2}-\d{2}$/;

// The filters from the query string; null when one is malformed. user, fund, action and outcome
// take one value or several, comma-separated: any of them.
function filterOf(req: Request): AuditFilter | null {
  const q = req.query;
  const text = (name: string) => (typeof q[name] === "string" ? (q[name] as string).trim() : "");
  const userIds = idValuesOf(q.user);
  const fundIds = idValuesOf(q.fund);
  const actions = valuesOf(q.action);
  const outcomes = valuesOf(q.outcome);
  if (!userIds || !fundIds || !actions || !outcomes) return null;
  if (actions.some((a) => !/^[a-z_.]{1,64}$/.test(a)) || outcomes.some((o) => !OUTCOMES.includes(o as Outcome))) return null;
  const filter: AuditFilter = { userIds, fundIds, actions, outcomes: outcomes as Outcome[] };
  if (text("before")) {
    const before = idOf(text("before"));
    if (before === null) return null;
    filter.before = before;
  }
  for (const name of ["from", "to"] as const) {
    if (!text(name)) continue;
    if (!DATE.test(text(name)) || Number.isNaN(Date.parse(text(name)))) return null;
    filter[name] = text(name);
  }
  return filter;
}

export function auditRoutes(db: Db | null): Router {
  const router = Router();

  router.get("/audit", async (req, res) => {
    if (!db) return unavailable(res);
    const filter = filterOf(req);
    if (!filter) return fail(res, 400, "invalid_filter");
    const rows = await readAudit(db, filter, PAGE + 1); // one more: is there a next page?
    res.json({ rows: rows.slice(0, PAGE), more: rows.length > PAGE });
  });

  router.get("/audit.csv", async (req, res) => {
    if (!db) return unavailable(res);
    const filter = filterOf(req);
    if (!filter) return fail(res, 400, "invalid_filter");
    const rows = await readAudit(db, { ...filter, before: null }, EXPORT_MAX);
    await audit(db, { action: "audit.exported", actor: actorOf(res), ip: ipOf(req), detail: { filter, rows: rows.length } });

    const day = new Date().toISOString().slice(0, 10);
    res.setHeader("content-type", "text/csv; charset=utf-8");
    res.setHeader("content-disposition", `attachment; filename="journal-audit-${day}.csv"`);
    res.send(auditCsv(rows));
  });

  return router;
}
