// The funds a signed-in user can see, with their range and their side on each; one fund's page (its
// share classes, who follows its range, its contacts and activity); the attachments of its conseils.
// Every query goes through the fund access rule (access.ts).
import { Router, type Request, type Response } from "express";
import { currentAccess, fundAccess, visibleFunds, type FundView } from "../access.ts";
import type { Db } from "../db.ts";
import { iso } from "../values.ts";
import { fail, idOf, recordDenied, signedIn, unavailable, userOf } from "./helpers.ts";

const DOCUMENTS_PAGE = 50;

type Row = Record<string, unknown>;


// The lead managers (two at most): marked on their access to the fund's range, shown while it is
// in force on the manager side and their account active (docs/roles-and-rights.md)
type Person = { id: number; name: string; email: string };
const person = (r: Row): Person => ({ id: Number(r.id), name: String(r.name ?? ""), email: String(r.email ?? "") });

export function fundRoutes(db: Db | null): Router {
  const router = Router();
  router.use(signedIn);

  // One fund the user can see, or null after answering 404 (and recording an attempt on an
  // existing fund they cannot see)
  async function load(db: Db, req: Request, res: Response): Promise<FundView | null> {
    const id = idOf(req.params.id);
    const { fund, exists } = id ? await fundAccess(db, userOf(res)!, id) : { fund: null, exists: false };
    if (fund) return fund;
    if (exists) await recordDenied(db, req, res, { object: { type: "fund", id: id! }, fundId: id, reason: "not_a_member" });
    fail(res, 404, "not_found");
    return null;
  }

  router.get("/", async (_req, res) => {
    if (!db) return unavailable(res);
    const user = userOf(res)!;
    const visible = visibleFunds(user, "f.id");
    const rows = await db.rows<Row>(
      `SELECT f.id, f.name, f.active, f.range_id, fr.name AS range_name, fa.side, fa.level,
              (SELECT COUNT(*) FROM requests r JOIN request_funds rf ON rf.request_id = r.id
                WHERE rf.fund_id = f.id AND r.status NOT IN ('closed', 'draft')) AS open_requests,
              (SELECT MAX(r.updated_at) FROM requests r JOIN request_funds rf ON rf.request_id = r.id
                WHERE rf.fund_id = f.id AND r.status <> 'draft') AS last_activity_at
         FROM funds f LEFT JOIN fund_ranges fr ON fr.id = f.range_id
         LEFT JOIN range_access fa ON fa.range_id = f.range_id AND fa.user_id = ? AND ${currentAccess("fa")}
        WHERE ${visible.sql}
        ORDER BY f.active DESC, f.name`,
      [user.id, ...visible.params],
    );
    // The lead managers of those funds (of their ranges), in one query
    const leadsVisible = visibleFunds(user, "lf.id");
    const leadRows = rows.length
      ? await db.rows<Row>(
          `SELECT lf.id AS fund_id, u.id, u.name, u.email
             FROM range_access fa JOIN funds lf ON lf.range_id = fa.range_id JOIN users u ON u.id = fa.user_id
            WHERE fa.is_lead AND fa.side = 'manager' AND u.active AND ${currentAccess("fa")} AND ${leadsVisible.sql}
            ORDER BY u.name, u.email`,
          leadsVisible.params,
        )
      : [];
    const leadsOf = (fundId: number) => leadRows.filter((l) => Number(l.fund_id) === fundId).map(person);
    res.json(
      rows.map((r) => ({
        id: Number(r.id),
        name: r.name,
        active: Boolean(r.active),
        range: r.range_id == null ? null : { id: Number(r.range_id), name: String(r.range_name ?? "") },
        side: r.side ?? null,
        level: r.level ?? null,
        leadManagers: leadsOf(Number(r.id)),
        openRequests: Number(r.open_requests ?? 0),
        lastActivityAt: iso(r.last_activity_at),
      })),
    );
  });

  // The home page's figures: for each active fund of the ranges the user follows, its conseils sent
  // over the last 12 months (and among them those accepted, in full or adapted, and refused), those
  // still open, and when the last one was sent. A conseil about several funds counts for each.
  // Administrators and auditors follow no range: an empty list.
  router.get("/activity", async (_req, res) => {
    if (!db) return unavailable(res);
    const user = userOf(res)!;
    const visible = visibleFunds(user, "f.id");
    const recent = "r.status <> 'draft' AND r.submitted_at >= DATE_SUB(UTC_TIMESTAMP(), INTERVAL 12 MONTH)";
    const rows = await db.rows<Row>(
      `SELECT f.id, f.name, fa.side,
              SUM(${recent}) AS sent,
              SUM(${recent} AND r.status = 'closed' AND r.outcome IN ('followed', 'partly_followed')) AS accepted,
              SUM(${recent} AND r.status = 'closed' AND r.outcome = 'not_followed') AS refused,
              SUM(r.status NOT IN ('draft', 'closed')) AS open_requests,
              MAX(CASE WHEN r.status <> 'draft' THEN r.submitted_at END) AS last_sent_at
         FROM funds f
         JOIN range_access fa ON fa.range_id = f.range_id AND fa.user_id = ? AND ${currentAccess("fa")}
         LEFT JOIN request_funds rf ON rf.fund_id = f.id
         LEFT JOIN requests r ON r.id = rf.request_id
        WHERE f.active AND ${visible.sql}
        GROUP BY f.id, f.name, fa.side
        ORDER BY f.name`,
      [user.id, ...visible.params],
    );
    res.json(
      rows.map((r) => ({
        id: Number(r.id),
        name: r.name,
        side: r.side,
        sent: Number(r.sent ?? 0),
        accepted: Number(r.accepted ?? 0),
        refused: Number(r.refused ?? 0),
        openRequests: Number(r.open_requests ?? 0),
        lastSentAt: iso(r.last_sent_at),
      })),
    );
  });

  // One fund: its share classes (open ones first), its current members (both sides, those following
  // its range: who sees its conseils; lead: one of its lead managers), its contacts and a summary of
  // its activity
  router.get("/:id", async (req, res) => {
    if (!db) return unavailable(res);
    const fund = await load(db, req, res);
    if (!fund) return;

    const [shareClasses, members, contacts, [activity]] = await Promise.all([
      db.rows<Row>(
        "SELECT id, name, isin, bloomberg_ticker, currency, active FROM fund_share_classes WHERE fund_id = ? ORDER BY active DESC, name",
        [fund.id],
      ),
      db.rows<{ id: number; name: string; email: string; side: string; level: string; is_lead: number; organisation: string | null }>(
        `SELECT u.id, u.name, u.email, fa.side, fa.level, fa.is_lead, o.name AS organisation
           FROM range_access fa JOIN funds mf ON mf.range_id = fa.range_id JOIN users u ON u.id = fa.user_id
           LEFT JOIN organisations o ON o.id = u.organisation_id
          WHERE mf.id = ? AND u.active AND ${currentAccess("fa")}
          ORDER BY fa.side, u.name, u.email`,
        [fund.id],
      ),
      db.rows<Row>("SELECT id, name, role, email, phone FROM fund_contacts WHERE fund_id = ? ORDER BY id", [fund.id]),
      db.rows<Row>(
        `SELECT (SELECT COUNT(*) FROM requests r JOIN request_funds rf ON rf.request_id = r.id
                  WHERE rf.fund_id = ? AND r.status NOT IN ('closed', 'draft')) AS open_requests,
                (SELECT MAX(r.updated_at) FROM requests r JOIN request_funds rf ON rf.request_id = r.id
                  WHERE rf.fund_id = ? AND r.status <> 'draft') AS last_activity_at,
                (SELECT COUNT(*) FROM documents d JOIN request_funds rf ON rf.request_id = d.request_id WHERE rf.fund_id = ?) AS documents,
                (SELECT COUNT(*) FROM official_documents WHERE fund_id = ? AND archived_at IS NULL) AS official_documents,
                (SELECT COUNT(*) FROM publications p JOIN publication_funds pf ON pf.publication_id = p.id
                  WHERE pf.fund_id = ? AND p.status = 'published') AS publications`,
        [fund.id, fund.id, fund.id, fund.id, fund.id],
      ),
    ]);

    res.json({
      ...fund,
      leadManagers: members.filter((m) => m.side === "manager" && Number(m.is_lead)).map(person),
      shareClasses: shareClasses.map((s) => ({
        id: Number(s.id),
        name: String(s.name),
        isin: String(s.isin),
        bloombergTicker: s.bloomberg_ticker == null ? null : String(s.bloomberg_ticker),
        currency: String(s.currency),
        active: Boolean(s.active),
      })),
      members: members.map((m) => ({
        id: Number(m.id),
        name: m.name,
        email: m.email,
        side: m.side,
        level: m.level,
        lead: m.side === "manager" && Boolean(Number(m.is_lead)),
        organisation: m.organisation,
      })),
      contacts: contacts.map((c) => ({ id: Number(c.id), name: c.name, role: c.role ?? null, email: c.email ?? null, phone: c.phone ?? null })),
      activity: {
        openRequests: Number(activity?.open_requests ?? 0),
        lastActivityAt: iso(activity?.last_activity_at),
        documents: Number(activity?.documents ?? 0),
        officialDocuments: Number(activity?.official_documents ?? 0),
        publications: Number(activity?.publications ?? 0),
      },
    });
  });

  // The documents of the fund's conseils (those about several funds included), newest first, with
  // the conseil they belong to.
  // The fund's official documents: routes/official-documents.ts.
  router.get("/:id/documents", async (req, res) => {
    if (!db) return unavailable(res);
    const page = req.query.page === undefined ? 0 : Number(req.query.page);
    if (!Number.isInteger(page) || page < 0 || page > 10_000) return fail(res, 400, "invalid_filter");
    const fund = await load(db, req, res);
    if (!fund) return;
    const rows = await db.rows<Row>(
      `SELECT d.id, d.name, d.content_type, d.size, d.created_at, r.id AS request_id, r.subject,
              u.id AS uploader_id, u.name AS uploader_name, u.email AS uploader_email
         FROM documents d JOIN requests r ON r.id = d.request_id JOIN users u ON u.id = d.uploaded_by
         JOIN request_funds rf ON rf.request_id = r.id
        WHERE rf.fund_id = ?
        ORDER BY d.id DESC LIMIT ${DOCUMENTS_PAGE + 1} OFFSET ${page * DOCUMENTS_PAGE}`,
      [fund.id],
    );
    res.json({
      rows: rows.slice(0, DOCUMENTS_PAGE).map((d) => ({
        id: Number(d.id),
        name: d.name,
        contentType: d.content_type,
        size: Number(d.size),
        createdAt: iso(d.created_at),
        request: { id: Number(d.request_id), subject: String(d.subject ?? "") },
        uploadedBy: { id: Number(d.uploader_id), name: String(d.uploader_name ?? ""), email: String(d.uploader_email ?? "") },
      })),
      more: rows.length > DOCUMENTS_PAGE,
    });
  });

  return router;
}
