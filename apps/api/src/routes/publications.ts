// Publications: the feed, the publisher's list, one publication with its reading figures, drafts,
// publishing, withdrawing. Who sees what goes through access.ts (visiblePublications), who may do
// what through publications.ts (allowedActions). Every change is written with its audit row, and
// publishing or withdrawing with its event, in one transaction.
import { Router, type Request, type Response } from "express";
import { publicationAudience, publishableFunds, seesEverything, visibleFunds, visiblePublications } from "../access.ts";
import { audit } from "../audit.ts";
import type { Db } from "../db.ts";
import {
  allowedActions,
  CATEGORIES,
  LIMITS,
  parseDraft,
  parseTarget,
  PHOTO_TYPES,
  STATUSES,
  tracksReading,
  type Category,
  type Draft,
  type Status,
  type Target,
} from "../publications.ts";
import { cleanText } from "../requests.ts";
import type { SessionUser } from "../sessions.ts";
import { iso } from "../values.ts";
import { actorOf, fail, idOf, ipOf, recordDenied, signedIn, unavailable, userOf } from "./helpers.ts";

const PAGE = 20;

// Documents listed with a draft that are not the author's own unattached publication uploads:
// the whole change is undone (thrown inside the transaction)
class DocumentsRejected extends Error {}

type Row = Record<string, unknown>;

const num = (v: unknown) => (v == null ? null : Number(v));
const marks = (n: number) => Array.from({ length: n }, () => "?").join(", ");

// The columns of a publication as the pages show it (the HTML apart: only the detail sends it)
const SELECT = `
  SELECT p.id, p.category, p.title, p.summary, p.target, p.organisation_id, o.name AS organisation_name,
         p.send_email, p.status, p.corrects_id, p.author_id, a.name AS author_name, a.email AS author_email,
         p.created_at, p.updated_at, p.published_at, p.recipient_count, p.withdrawn_at, p.withdraw_reason,
         p.withdrawn_by, w.name AS withdrawn_by_name, w.email AS withdrawn_by_email,
         EXISTS (SELECT 1 FROM publications c WHERE c.corrects_id = p.id AND c.status = 'published') AS corrected
    FROM publications p
    JOIN users a ON a.id = p.author_id
    LEFT JOIN organisations o ON o.id = p.organisation_id
    LEFT JOIN users w ON w.id = p.withdrawn_by`;

const person = (id: unknown, name: unknown, email: unknown) =>
  id == null ? null : { id: Number(id), name: String(name ?? ""), email: String(email ?? "") };

function summary(r: Row, funds: { id: number; name: string }[], read: boolean | null) {
  return {
    id: Number(r.id),
    category: r.category,
    title: r.title,
    summary: r.summary,
    target: r.target,
    organisation: r.organisation_id == null ? null : { id: Number(r.organisation_id), name: String(r.organisation_name ?? "") },
    funds,
    status: r.status as Status,
    sendEmail: Boolean(Number(r.send_email)),
    correctsId: num(r.corrects_id),
    corrected: Boolean(Number(r.corrected)),
    author: person(r.author_id, r.author_name, r.author_email),
    createdAt: iso(r.created_at),
    updatedAt: iso(r.updated_at),
    publishedAt: iso(r.published_at),
    withdrawnAt: iso(r.withdrawn_at),
    read,
  };
}

export function publicationRoutes(db: Db | null, afterChange: () => void = () => {}): Router {
  const router = Router();
  router.use(signedIn);
  const me = (res: Response) => userOf(res)!;

  const trace = (t: Db, req: Request, res: Response, action: string, publicationId: number, detail?: Record<string, unknown>) =>
    audit(t, { action, actor: actorOf(res), ip: ipOf(req), object: { type: "publication", id: publicationId }, detail });

  // The publishing pages are for the accounts an administrator allowed to publish, administrators
  // included (another administrator ticks it: never on oneself, admin.ts); administrators and
  // auditors read the full list.
  // Anyone else: refused, and recorded.
  async function publisherOnly(req: Request, res: Response, orReaders = false): Promise<boolean> {
    const user = me(res);
    if (user.canPublish || (orReaders && seesEverything(user))) return true;
    await recordDenied(db!, req, res, { reason: "publisher_only" });
    fail(res, 403, "publish_not_allowed");
    return false;
  }

  // The targeted funds of some publications, as the reader may see them: the name of a fund they
  // have no access to is not theirs to know
  // With the name of each fund's range: the pages say who it is for by range
  type TargetFund = { id: number; name: string; range: string | null };
  async function fundsOf(t: Db, user: SessionUser, ids: number[]): Promise<Map<number, TargetFund[]>> {
    const map = new Map<number, TargetFund[]>();
    if (ids.length === 0) return map;
    const visible = visibleFunds(user, "f.id");
    const rows = await t.rows<{ publication_id: number; id: number; name: string; range_name: string | null }>(
      `SELECT pf.publication_id, f.id, f.name, r.name AS range_name FROM publication_funds pf JOIN funds f ON f.id = pf.fund_id
         LEFT JOIN fund_ranges r ON r.id = f.range_id
        WHERE pf.publication_id IN (${marks(ids.length)}) AND ${visible.sql} ORDER BY f.name`,
      [...ids, ...visible.params],
    );
    for (const r of rows) {
      const key = Number(r.publication_id);
      map.set(key, [...(map.get(key) ?? []), { id: Number(r.id), name: r.name, range: r.range_name ?? null }]);
    }
    return map;
  }

  // The photos of some publications (their images, in the order they were added), for the cards of
  // the feed. Each one is fetched by the page like any document's preview, and recorded as such.
  type Photo = { id: number; name: string; contentType: string; size: number };
  async function photosOf(t: Db, ids: number[]): Promise<Map<number, Photo[]>> {
    const map = new Map<number, Photo[]>();
    if (ids.length === 0) return map;
    const rows = await t.rows<{ publication_id: number; id: number; name: string; content_type: string; size: number }>(
      `SELECT publication_id, id, name, content_type, size FROM documents
        WHERE publication_id IN (${marks(ids.length)}) AND content_type IN (${marks(PHOTO_TYPES.length)}) ORDER BY id`,
      [...ids, ...PHOTO_TYPES],
    );
    for (const r of rows) {
      const key = Number(r.publication_id);
      map.set(key, [...(map.get(key) ?? []), { id: Number(r.id), name: r.name, contentType: r.content_type, size: Number(r.size) }]);
    }
    return map;
  }

  // One publication the user can see, locked for the change when forUpdate; null otherwise. An
  // existing one they cannot see is recorded as a refused access (same answer to the browser).
  async function load(t: Db, req: Request, res: Response, id: number, forUpdate = false): Promise<Row | null> {
    const user = me(res);
    const visible = visiblePublications(user);
    const [row] = await t.rows<Row>(`${SELECT} WHERE p.id = ? AND ${visible.sql}${forUpdate ? " FOR UPDATE OF p" : ""}`, [id, ...visible.params]);
    if (row) return row;
    const [exists] = await t.rows<{ id: number }>("SELECT id FROM publications WHERE id = ?", [id]);
    if (exists) await recordDenied(t, req, res, { object: { type: "publication", id }, reason: "not_a_reader" });
    return null;
  }

  const actionsOf = (user: SessionUser, row: Row) =>
    allowedActions({ status: row.status as Status, authorId: Number(row.author_id) }, user);

  // Whether the publisher manages these funds today (publishableFunds). With `sincePublished`,
  // for what an existing publication targets: a fund deactivated since reaches no one and does
  // not count.
  async function managesFunds(t: Db, user: SessionUser, fundIds: number[], sincePublished = false): Promise<boolean> {
    let ids = fundIds;
    if (sincePublished && ids.length) {
      const active = await t.rows<{ id: number }>(`SELECT id FROM funds WHERE id IN (${marks(ids.length)}) AND active`, ids);
      ids = active.map((f) => Number(f.id));
    }
    const allowed = new Set((await publishableFunds(t, user)).map((f) => f.id));
    return ids.every((id) => allowed.has(id));
  }

  // The target of a draft must be one the publisher may reach: an active organisation, or funds
  // they manage. A correction keeps the target of what it corrects, checked the same way for its
  // author (`correction`). Null when it is fine, otherwise the error code.
  async function checkTarget(t: Db, user: SessionUser, target: Target, correction = false): Promise<string | null> {
    if (target.target === "organisation") {
      const [org] = await t.rows<{ id: number }>("SELECT id FROM organisations WHERE id = ? AND active", [target.organisationId]);
      return org ? null : "invalid_target";
    }
    if (target.target === "funds") return (await managesFunds(t, user, target.fundIds, correction)) ? null : "invalid_target";
    return null;
  }

  // The reading figures and the readers' names: administrators, auditors, and its author while
  // they still manage the funds it targets. Taken off the range, or moved to another organisation,
  // the author keeps their publication but no longer sees who follows the range today.
  async function seesReadings(t: Db, user: SessionUser, row: Row): Promise<boolean> {
    if (seesEverything(user)) return true;
    if (Number(row.author_id) !== user.id) return false;
    if (row.target !== "funds") return true;
    return managesFunds(t, user, (await targetOf(t, row)).fundIds, true);
  }

  // The target of the publication a correction corrects: a correction reaches the same people
  async function targetOf(t: Db, row: Row): Promise<Target> {
    const funds = await t.rows<{ fund_id: number }>("SELECT fund_id FROM publication_funds WHERE publication_id = ? ORDER BY fund_id", [row.id]);
    return {
      target: row.target as Target["target"],
      organisationId: num(row.organisation_id),
      fundIds: funds.map((f) => Number(f.fund_id)),
    };
  }

  async function saveFunds(t: Db, publicationId: number, fundIds: number[]) {
    await t.run("DELETE FROM publication_funds WHERE publication_id = ?", [publicationId]);
    if (fundIds.length) {
      await t.run(
        `INSERT INTO publication_funds (publication_id, fund_id) VALUES ${fundIds.map(() => "(?, ?)").join(", ")}`,
        fundIds.flatMap((fundId) => [publicationId, fundId]),
      );
    }
  }

  // The documents of a draft: the author's own uploads for a publication, not attached yet. Those
  // taken off go back to unattached (the daily purge removes them).
  async function saveDocuments(t: Db, publicationId: number, ids: number[], userId: number) {
    const current = (await t.rows<{ id: number }>("SELECT id FROM documents WHERE publication_id = ?", [publicationId])).map((d) => Number(d.id));
    const removed = current.filter((id) => !ids.includes(id));
    const added = ids.filter((id) => !current.includes(id));
    if (removed.length) {
      await t.run(`UPDATE documents SET publication_id = NULL WHERE publication_id = ? AND id IN (${marks(removed.length)})`, [publicationId, ...removed]);
    }
    if (added.length) {
      const n = await t.run(
        `UPDATE documents SET publication_id = ?
          WHERE id IN (${marks(added.length)}) AND uploaded_by = ? AND fund_id IS NULL AND request_id IS NULL AND publication_id IS NULL`,
        [publicationId, ...added, userId],
      );
      if (n !== added.length) throw new DocumentsRejected();
    }
  }

  // --- The feed: the published publications the user sees, newest first.
  // Filters: category, range (the « Publications » page), fund (a fund's page), unread=1, page;
  // limit (the home page asks for a few).
  router.get("/", async (req, res) => {
    if (!db) return unavailable(res);
    const user = me(res);
    const q = req.query;
    const visible = visiblePublications(user);
    const where = ["p.status = 'published'", visible.sql];
    const params: unknown[] = [user.id, ...visible.params];

    if (q.category !== undefined) {
      if (!CATEGORIES.includes(q.category as Category)) return fail(res, 400, "invalid_filter");
      where.push("p.category = ?");
      params.push(q.category);
    }
    if (q.fund !== undefined) {
      const fund = idOf(q.fund);
      if (fund === null) return fail(res, 400, "invalid_filter");
      where.push("p.target = 'funds' AND EXISTS (SELECT 1 FROM publication_funds x WHERE x.publication_id = p.id AND x.fund_id = ?)");
      params.push(fund);
    }
    // Targeted at a range: at one or more of its funds (the form targets a range whole)
    if (q.range !== undefined) {
      const range = idOf(q.range);
      if (range === null) return fail(res, 400, "invalid_filter");
      where.push(
        "p.target = 'funds' AND EXISTS (SELECT 1 FROM publication_funds x JOIN funds xf ON xf.id = x.fund_id WHERE x.publication_id = p.id AND xf.range_id = ?)",
      );
      params.push(range);
    }
    if (q.unread === "1") {
      where.push("r.read_at IS NULL AND p.author_id <> ?");
      params.push(user.id);
    }
    const page = q.page === undefined ? 0 : Number(q.page);
    const size = q.limit === undefined ? PAGE : Number(q.limit);
    if (!Number.isInteger(page) || page < 0 || page > 10_000 || !Number.isInteger(size) || size < 1 || size > 50) {
      return fail(res, 400, "invalid_filter");
    }

    const rows = await db.rows<Row>(
      `${SELECT.replace("FROM publications p", "FROM publications p LEFT JOIN publication_recipients r ON r.publication_id = p.id AND r.user_id = ?")
        .replace("AS corrected", "AS corrected, r.read_at")}
        WHERE ${where.join(" AND ")} ORDER BY p.published_at DESC, p.id DESC LIMIT ${size + 1} OFFSET ${page * size}`,
      params,
    );
    const shown = rows.slice(0, size);
    const ids = shown.map((r) => Number(r.id));
    const [funds, photos] = await Promise.all([fundsOf(db, user, ids), photosOf(db, ids)]);
    res.json({
      rows: shown.map((r) => ({
        ...summary(r, funds.get(Number(r.id)) ?? [], tracksReading(user, Number(r.author_id)) ? r.read_at != null : null),
        photos: photos.get(Number(r.id)) ?? [],
      })),
      more: rows.length > size,
    });
  });

  // --- The managers' home: for each category, the last publication the user sees (theirs
  // included) and how many went out over the last 12 months. A category never published is absent.
  router.get("/latest", async (_req, res) => {
    if (!db) return unavailable(res);
    const user = me(res);
    const visible = visiblePublications(user);
    const rows = await db.rows<Row>(
      `SELECT id, category, title, published_at, last_year FROM (
         SELECT p.id, p.category, p.title, p.published_at,
                ROW_NUMBER() OVER (PARTITION BY p.category ORDER BY p.published_at DESC, p.id DESC) AS n,
                SUM(p.published_at >= DATE_SUB(UTC_TIMESTAMP(), INTERVAL 12 MONTH)) OVER (PARTITION BY p.category) AS last_year
           FROM publications p
          WHERE p.status = 'published' AND ${visible.sql}) x
        WHERE n = 1`,
      visible.params,
    );
    res.json(
      rows.map((r) => ({
        category: r.category,
        last: { id: Number(r.id), title: r.title, publishedAt: iso(r.published_at) },
        lastYear: Number(r.last_year ?? 0),
      })),
    );
  });

  // --- The publisher's list: their own publications, every status (administrators and auditors: all)
  router.get("/manage", async (req, res) => {
    if (!db) return unavailable(res);
    if (!(await publisherOnly(req, res, true))) return;
    const user = me(res);
    const where: string[] = [];
    const params: unknown[] = [];
    if (!seesEverything(user)) {
      where.push("p.author_id = ?");
      params.push(user.id);
    }
    if (req.query.status !== undefined) {
      if (!STATUSES.includes(req.query.status as Status)) return fail(res, 400, "invalid_filter");
      where.push("p.status = ?");
      params.push(req.query.status);
    }
    const page = req.query.page === undefined ? 0 : Number(req.query.page);
    if (!Number.isInteger(page) || page < 0 || page > 10_000) return fail(res, 400, "invalid_filter");

    const rows = await db.rows<Row>(
      `${SELECT.replace(
        "AS corrected",
        `AS corrected,
         (SELECT COUNT(*) FROM publication_recipients r WHERE r.publication_id = p.id AND r.at_publication AND r.read_at IS NOT NULL) AS readers`,
      )}
        ${where.length ? `WHERE ${where.join(" AND ")}` : ""}
        ORDER BY COALESCE(p.published_at, p.updated_at) DESC, p.id DESC LIMIT ${PAGE + 1} OFFSET ${page * PAGE}`,
      params,
    );
    const shown = rows.slice(0, PAGE);
    const funds = await fundsOf(db, user, shown.map((r) => Number(r.id)));
    res.json({
      rows: shown.map((r) => ({
        ...summary(r, funds.get(Number(r.id)) ?? [], null),
        recipients: num(r.recipient_count),
        readers: Number(r.readers ?? 0),
      })),
      more: rows.length > PAGE,
    });
  });

  // --- What the editor offers: the organisations and the funds the publisher may target
  // The funds come with their range: the form offers ranges (access is given by range, so a fund
  // reaches everyone following its range), and sends all the funds of each range chosen
  router.get("/form", async (req, res) => {
    if (!db) return unavailable(res);
    if (!(await publisherOnly(req, res))) return;
    const [organisations, funds] = await Promise.all([
      db.rows<{ id: number; name: string }>("SELECT id, name FROM organisations WHERE active ORDER BY name"),
      publishableFunds(db, me(res)),
    ]);
    const ranges = funds.length
      ? await db.rows<{ fund_id: number; id: number; name: string }>(
          `SELECT f.id AS fund_id, r.id, r.name FROM funds f JOIN fund_ranges r ON r.id = f.range_id WHERE f.id IN (${marks(funds.length)})`,
          funds.map((f) => f.id),
        )
      : [];
    const rangeOf = new Map(ranges.map((r) => [Number(r.fund_id), { id: Number(r.id), name: r.name }]));
    res.json({
      organisations: organisations.map((o) => ({ id: Number(o.id), name: o.name })),
      funds: funds.map((f) => ({ ...f, range: rangeOf.get(f.id) ?? null })),
    });
  });

  // --- How many people a target reaches today (the editor shows it before publishing). Only a
  // target the publisher may reach: the followers of a fund they do not manage are not theirs to
  // count, and an id they do not manage gets the same answer whether it exists or not.
  router.get("/audience", async (req, res) => {
    if (!db) return unavailable(res);
    if (!(await publisherOnly(req, res))) return;
    const parsed = parseTarget({ target: req.query.target, organisationId: req.query.organisation, fundIds: req.query.funds });
    if (!parsed.ok) return fail(res, 400, parsed.error);
    const problem = await checkTarget(db, me(res), parsed.value);
    if (problem) return fail(res, 400, problem);
    res.json({ count: (await publicationAudience(db, parsed.value, me(res).id)).length });
  });

  // --- One publication: its content, documents, links to its correction(s), what the user may do,
  // and for its author, the administrators and the auditors, the reading figures.
  router.get("/:id", async (req, res) => {
    if (!db) return unavailable(res);
    const user = me(res);
    const id = idOf(req.params.id);
    const row = id ? await load(db, req, res, id) : null;
    if (!row) return fail(res, 404, "not_found");

    const visible = visiblePublications(user, "c");
    const [[content], documents, funds, corrects, corrections] = await Promise.all([
      db.rows<{ html: string | null }>("SELECT html FROM publications WHERE id = ?", [id]),
      db.rows<Row>("SELECT id, name, content_type, size FROM documents WHERE publication_id = ? ORDER BY id", [id]),
      fundsOf(db, user, [id!]),
      row.corrects_id == null
        ? Promise.resolve([] as Row[])
        : db.rows<Row>(`SELECT c.id, c.title, c.published_at FROM publications c WHERE c.id = ? AND c.status = 'published' AND ${visible.sql}`, [
            row.corrects_id,
            ...visible.params,
          ]),
      db.rows<Row>(
        `SELECT c.id, c.title, c.published_at FROM publications c WHERE c.corrects_id = ? AND c.status = 'published' AND ${visible.sql} ORDER BY c.published_at`,
        [id, ...visible.params],
      ),
    ]);

    // Compliance: who read which publication. A reader's first reading counts in the figures.
    const authorId = Number(row.author_id);
    let read: boolean | null = null;
    await db.tx(async (t) => {
      await trace(t, req, res, "publication.viewed", id!);
      if (row.status !== "published" || !tracksReading(user, authorId)) return;
      read = true;
      const first = await t.run(
        "UPDATE publication_recipients SET read_at = UTC_TIMESTAMP() WHERE publication_id = ? AND user_id = ? AND read_at IS NULL",
        [id, user.id],
      );
      // Not among the recipients written at publication (joined a fund since): a row of their own
      if (!first) {
        await t.run(
          "INSERT IGNORE INTO publication_recipients (publication_id, user_id, at_publication, read_at) VALUES (?, ?, FALSE, UTC_TIMESTAMP())",
          [id, user.id],
        );
      }
    });

    let stats = null;
    if (await seesReadings(db, user, row)) {
      const [s] = await db.rows<Row>(
        `SELECT COALESCE(SUM(at_publication), 0) AS recipients,
                COALESCE(SUM(at_publication AND read_at IS NOT NULL), 0) AS readers,
                COALESCE(SUM(NOT at_publication AND read_at IS NOT NULL), 0) AS late_readers,
                COALESCE(SUM(email_status = 'pending'), 0) AS pending,
                COALESCE(SUM(email_status = 'sent'), 0) AS sent,
                COALESCE(SUM(email_status = 'opted_out'), 0) AS opted_out,
                COALESCE(SUM(email_status = 'failed'), 0) AS failed,
                COALESCE(SUM(email_status = 'skipped'), 0) AS skipped
           FROM publication_recipients WHERE publication_id = ?`,
        [id],
      );
      stats = {
        recipients: Number(s?.recipients ?? 0),
        readers: Number(s?.readers ?? 0),
        lateReaders: Number(s?.late_readers ?? 0),
        emails: {
          pending: Number(s?.pending ?? 0),
          sent: Number(s?.sent ?? 0),
          optedOut: Number(s?.opted_out ?? 0),
          failed: Number(s?.failed ?? 0),
          skipped: Number(s?.skipped ?? 0),
        },
      };
    }

    const link = (r: Row) => ({ id: Number(r.id), title: String(r.title), publishedAt: iso(r.published_at) });
    res.json({
      ...summary(row, funds.get(id!) ?? [], read),
      html: content?.html ?? null,
      documents: documents.map((d) => ({ id: Number(d.id), name: d.name, contentType: d.content_type, size: Number(d.size) })),
      corrects: corrects[0] ? link(corrects[0]) : null,
      corrections: corrections.map(link),
      withdrawnBy: person(row.withdrawn_by, row.withdrawn_by_name, row.withdrawn_by_email),
      withdrawReason: row.withdraw_reason ?? null,
      recipients: num(row.recipient_count),
      actions: actionsOf(user, row),
      stats,
    });
  });

  // --- Who received and read it: for the administrators, the auditors, and its author while they
  // still manage its funds (seesReadings)
  router.get("/:id/readers", async (req, res) => {
    if (!db) return unavailable(res);
    const user = me(res);
    const id = idOf(req.params.id);
    const row = id ? await load(db, req, res, id) : null;
    if (!row) return fail(res, 404, "not_found");
    if (!(await seesReadings(db, user, row))) {
      await recordDenied(db, req, res, { object: { type: "publication", id: id! }, reason: "author_only" });
      return fail(res, 403, "author_only");
    }
    const rows = await db.rows<Row>(
      `SELECT u.id, u.name, u.email, o.name AS organisation, r.at_publication, r.read_at, r.email_status
         FROM publication_recipients r JOIN users u ON u.id = r.user_id LEFT JOIN organisations o ON o.id = u.organisation_id
        WHERE r.publication_id = ?
        ORDER BY r.read_at IS NULL, r.read_at DESC, u.name, u.email
        LIMIT 5000`,
      [id],
    );
    res.json(
      rows.map((r) => ({
        id: Number(r.id),
        name: r.name,
        email: r.email,
        organisation: r.organisation ?? null,
        atPublication: Boolean(Number(r.at_publication)),
        readAt: iso(r.read_at),
        emailStatus: r.email_status ?? null,
      })),
    );
  });

  // --- A new draft. With correctsId: a correction by its author, for the same people as the
  // publication it corrects, as long as the author still manages its funds.
  router.post("/", async (req, res) => {
    if (!db) return unavailable(res);
    if (!(await publisherOnly(req, res))) return;
    const user = me(res);
    const parsed = parseDraft(req.body);
    if (!parsed.ok) return fail(res, 400, parsed.error);
    const draft: Draft = parsed.value;
    const correctsRaw = (req.body as Record<string, unknown> | undefined)?.correctsId;
    const correctsId = correctsRaw === undefined || correctsRaw === null ? null : idOf(correctsRaw);
    if (correctsRaw != null && correctsId === null) return fail(res, 400, "invalid_correction");

    const result = await db
      .tx(async (t) => {
        let target: Target = draft;
        if (correctsId !== null) {
          const original = await load(t, req, res, correctsId);
          if (!original || !actionsOf(user, original).correct) return "invalid_correction";
          target = await targetOf(t, original);
        }
        const problem = await checkTarget(t, user, target, correctsId !== null);
        if (problem) return problem;
        await t.run(
          `INSERT INTO publications (category, title, summary, html, target, organisation_id, send_email, corrects_id, author_id)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          [draft.category, draft.title, draft.summary, draft.html, target.target, target.organisationId, draft.sendEmail, correctsId, user.id],
        );
        const [row] = await t.rows<{ id: number }>("SELECT LAST_INSERT_ID() AS id");
        const id = Number(row!.id);
        await saveFunds(t, id, target.fundIds);
        await saveDocuments(t, id, draft.documents, user.id);
        await trace(t, req, res, "publication.created", id, {
          category: draft.category,
          title: draft.title,
          target: target.target,
          organisationId: target.organisationId,
          fundIds: target.fundIds,
          sendEmail: draft.sendEmail,
          correctsId,
          documents: draft.documents,
        });
        return id;
      })
      .catch((err: unknown) => {
        if (err instanceof DocumentsRejected) return "invalid_documents"; // everything undone
        throw err;
      });
    if (typeof result === "string") return fail(res, 400, result);
    res.status(201).json({ id: result });
  });

  // A change on a publication: loads and locks it, checks the action is allowed, runs `work`.
  // Answers 404 (cannot see it), 409 (not allowed in its current state), the error `work` gives,
  // or what `work` returns.
  async function change(
    req: Request,
    res: Response,
    action: keyof ReturnType<typeof allowedActions>,
    work: (t: Db, row: Row, id: number) => Promise<{ error: string; status?: number } | Record<string, unknown> | null>,
  ) {
    if (!db) return unavailable(res);
    const user = me(res);
    const id = idOf(req.params.id);
    if (id === null) return fail(res, 404, "not_found");
    const result = await db
      .tx(async (t) => {
        const row = await load(t, req, res, id, true);
        if (!row) return { error: "not_found", status: 404 };
        if (!actionsOf(user, row)[action]) return { error: "not_allowed", status: 409 };
        return work(t, row, id);
      })
      .catch((err: unknown) => {
        if (err instanceof DocumentsRejected) return { error: "invalid_documents", status: 400 };
        throw err;
      });
    if (result && typeof result.error === "string") return fail(res, Number(result.status ?? 400), result.error);
    if (result) res.json(result);
    else res.status(204).end();
  }

  // --- Change a draft (a correction keeps the target of what it corrects)
  router.post("/:id", (req, res) => {
    const parsed = parseDraft(req.body);
    if (!parsed.ok) return fail(res, 400, parsed.error);
    const draft = parsed.value;
    return change(req, res, "edit", async (t, row, id) => {
      const user = me(res);
      let target: Target = draft;
      if (row.corrects_id != null) target = await targetOf(t, row);
      else {
        const problem = await checkTarget(t, user, target);
        if (problem) return { error: problem };
      }
      await t.run(
        `UPDATE publications SET category = ?, title = ?, summary = ?, html = ?, target = ?, organisation_id = ?, send_email = ?,
                updated_at = UTC_TIMESTAMP()
          WHERE id = ? AND status = 'draft'`,
        [draft.category, draft.title, draft.summary, draft.html, target.target, target.organisationId, draft.sendEmail, id],
      );
      await saveFunds(t, id, target.fundIds);
      await saveDocuments(t, id, draft.documents, user.id);
      await trace(t, req, res, "publication.updated", id, {
        category: draft.category,
        title: draft.title,
        target: target.target,
        organisationId: target.organisationId,
        fundIds: target.fundIds,
        sendEmail: draft.sendEmail,
        documents: draft.documents,
      });
      return null;
    });
  });

  // --- Delete a draft: never published, nothing to keep but the audit row. Its documents go back
  // to unattached, and the daily purge removes them.
  router.post("/:id/delete", (req, res) =>
    change(req, res, "delete", async (t, row, id) => {
      await t.run("UPDATE documents SET publication_id = NULL WHERE publication_id = ?", [id]);
      await t.run("DELETE FROM publication_funds WHERE publication_id = ?", [id]);
      await t.run("DELETE FROM publications WHERE id = ? AND status = 'draft'", [id]);
      await trace(t, req, res, "publication.deleted", id, { title: row.title });
      return null;
    }),
  );

  // --- Publish: the recipients reached today are written (they get the e-mail if asked, and are
  // the base of the reading figures); from then on it never changes.
  router.post("/:id/publish", async (req, res) => {
    await change(req, res, "publish", async (t, row, id) => {
      const user = me(res);
      const target = await targetOf(t, row);
      const problem = await checkTarget(t, user, target, row.corrects_id != null); // the author may have left a fund since
      if (problem) return { error: problem };
      const recipients = await publicationAudience(t, target, Number(row.author_id));
      if (recipients.length === 0) return { error: "no_recipients" };
      const sendEmail = Boolean(Number(row.send_email));
      const n = await t.run(
        `UPDATE publications SET status = 'published', published_at = UTC_TIMESTAMP(), updated_at = UTC_TIMESTAMP(), recipient_count = ?
          WHERE id = ? AND status = 'draft'`,
        [recipients.length, id],
      );
      if (n !== 1) return { error: "not_allowed", status: 409 };
      for (let i = 0; i < recipients.length; i += 500) {
        const chunk = recipients.slice(i, i + 500);
        await t.run(
          `INSERT INTO publication_recipients (publication_id, user_id, at_publication, email_status) VALUES ${chunk.map(() => "(?, ?, TRUE, ?)").join(", ")}`,
          chunk.flatMap((userId) => [id, userId, sendEmail ? "pending" : null]),
        );
      }
      await t.run("INSERT INTO events (type, fund_id, request_id, author_id, detail) VALUES ('publication.published', NULL, NULL, ?, ?)", [
        user.id,
        JSON.stringify({ publicationId: id, recipients: recipients.length }),
      ]);
      await trace(t, req, res, "publication.published", id, {
        title: row.title,
        target: target.target,
        organisationId: target.organisationId,
        fundIds: target.fundIds,
        recipients: recipients.length,
        sendEmail,
        correctsId: num(row.corrects_id),
      });
      return { recipients: recipients.length };
    });
    if (res.statusCode === 200) afterChange(); // the e-mails go out now, not at the next round
  });

  // --- Withdraw, with a reason: gone for its readers, kept for its author, the administrators,
  // the auditors and the audit trail. E-mails not sent yet are not sent.
  router.post("/:id/withdraw", (req, res) => {
    const reason = cleanText((req.body as Record<string, unknown> | undefined)?.reason, LIMITS.reason);
    if (!reason) return fail(res, 400, "invalid_reason");
    return change(req, res, "withdraw", async (t, row, id) => {
      const user = me(res);
      const n = await t.run(
        `UPDATE publications SET status = 'withdrawn', withdrawn_at = UTC_TIMESTAMP(), withdrawn_by = ?, withdraw_reason = ?,
                updated_at = UTC_TIMESTAMP()
          WHERE id = ? AND status = 'published'`,
        [user.id, reason, id],
      );
      if (n !== 1) return { error: "not_allowed", status: 409 };
      await t.run("UPDATE publication_recipients SET email_status = 'skipped' WHERE publication_id = ? AND email_status = 'pending'", [id]);
      await t.run("INSERT INTO events (type, fund_id, request_id, author_id, detail) VALUES ('publication.withdrawn', NULL, NULL, ?, ?)", [
        user.id,
        JSON.stringify({ publicationId: id }),
      ]);
      await trace(t, req, res, "publication.withdrawn", id, { title: row.title, reason });
      return null;
    });
  });

  return router;
}
