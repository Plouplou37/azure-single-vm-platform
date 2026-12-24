// GET /api/search?q=, for the search box of the top bar: what the signed-in user may see that
// matches q, a few of each kind:
// - funds: by name, or by a share class's name, ISIN or Bloomberg ticker;
// - official documents: by title or file name (the archived ones too, for whoever sees them);
// - publications: by title or summary (their own drafts included, as in their list).
// The conseils are searched by their own list, GET /api/requests?q=, with its own rules: the box
// asks both. Every condition comes from access.ts.
import { Router } from "express";
import { visibleFunds, visibleOfficialDocuments, visiblePublications } from "../access.ts";
import type { Db } from "../db.ts";
import { likePattern, searchText, SHOWN } from "../search.ts";
import { iso } from "../values.ts";
import { dayText } from "./access-periods.ts";
import { fail, signedIn, unavailable, userOf } from "./helpers.ts";

type Row = Record<string, unknown>;

// One more than shown: tells whether there are more
const page = <T>(rows: T[]) => ({ rows: rows.slice(0, SHOWN), more: rows.length > SHOWN });

export function searchRoutes(db: Db | null): Router {
  const router = Router();
  router.use(signedIn);

  router.get("/", async (req, res) => {
    if (!db) return unavailable(res);
    const text = searchText(req.query.q);
    if (!text) return fail(res, 400, "search_too_short");
    const p = likePattern(text);
    const user = userOf(res)!;
    const funds = visibleFunds(user, "f.id");
    const documents = visibleOfficialDocuments(user);
    const publications = visiblePublications(user);
    const shareClassMatches = "(sc.isin LIKE ? OR sc.name LIKE ? OR sc.bloomberg_ticker LIKE ?)";

    const [fundRows, documentRows, publicationRows] = await Promise.all([
      // The share class that matched, if it is one, shown under the fund's name
      db.rows<Row>(
        `SELECT f.id, f.name, f.active,
                (SELECT CONCAT(sc.name, ' · ', sc.isin) FROM fund_share_classes sc
                  WHERE sc.fund_id = f.id AND ${shareClassMatches} ORDER BY sc.active DESC, sc.name LIMIT 1) AS share_class
           FROM funds f
          WHERE ${funds.sql}
            AND (f.name LIKE ? OR EXISTS (SELECT 1 FROM fund_share_classes sc WHERE sc.fund_id = f.id AND ${shareClassMatches}))
          ORDER BY f.active DESC, f.name
          LIMIT ${SHOWN + 1}`,
        [p, p, p, ...funds.params, p, p, p, p],
      ),
      db.rows<Row>(
        `SELECT od.id, od.fund_id, f.name AS fund_name, od.title, od.as_of, od.archived_at, c.name AS category, d.name AS file_name
           FROM official_documents od
           JOIN funds f ON f.id = od.fund_id
           JOIN documents d ON d.id = od.document_id
           JOIN document_categories c ON c.id = od.category_id
          WHERE ${documents.sql} AND (od.title LIKE ? OR d.name LIKE ?)
          ORDER BY od.archived_at IS NOT NULL, od.as_of DESC, od.id DESC
          LIMIT ${SHOWN + 1}`,
        [...documents.params, p, p],
      ),
      db.rows<Row>(
        `SELECT p.id, p.category, p.title, p.status, p.published_at, p.updated_at
           FROM publications p
          WHERE ${publications.sql} AND (p.title LIKE ? OR p.summary LIKE ?)
          ORDER BY COALESCE(p.published_at, p.updated_at) DESC, p.id DESC
          LIMIT ${SHOWN + 1}`,
        [...publications.params, p, p],
      ),
    ]);

    res.json({
      funds: page(fundRows.map((r) => ({ id: Number(r.id), name: r.name, active: Boolean(r.active), shareClass: r.share_class ?? null }))),
      documents: page(
        documentRows.map((r) => ({
          id: Number(r.id),
          fund: { id: Number(r.fund_id), name: r.fund_name },
          title: r.title,
          fileName: r.file_name,
          category: r.category,
          asOf: dayText(r.as_of),
          archived: r.archived_at != null,
        })),
      ),
      publications: page(
        publicationRows.map((r) => ({
          id: Number(r.id),
          category: r.category,
          title: r.title,
          status: r.status,
          publishedAt: iso(r.published_at),
        })),
      ),
    });
  });

  return router;
}
