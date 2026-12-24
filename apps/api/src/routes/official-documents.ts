// A fund's official documents (« Documents officiels »: prospectus, KID, reportings…) and its own
// categories, under /api/funds/:id (docs/roles-and-rights.md). Who may do what: access.ts
// officialDocumentRights.
// - GET  official-documents: the categories, the documents in force (?archived=1: the archived
//   ones too, for those who see them), the share classes, what the user may do.
// - POST official-documents: publish files already uploaded (POST /api/documents?fund=, antivirus
//   included), each in a category (none: « Autres »), with a title, a date, a share class.
// - POST official-documents/:docId: change one (moving it to another category: organisers only);
//   …/replace: a new version, the old one archived; …/archive: withdrawn, kept.
// - POST document-categories (…/:categoryId): the fund's own categories, by its organisers.
// Every change is audited; publishing and archiving also write a business event (events).
import { Router, type Request, type Response } from "express";
import { officialDocumentRights, parisToday, type OfficialRights } from "../access.ts";
import { audit } from "../audit.ts";
import type { Db } from "../db.ts";
import { parseCategory, parseEdit, parsePublish } from "../officialDocuments.ts";
import { iso } from "../values.ts";
import { dayText } from "./access-periods.ts";
import { actorOf, fail, idOf, ipOf, recordDenied, signedIn, unavailable, userOf } from "./helpers.ts";

type Row = Record<string, unknown>;

const by = (name: unknown, email: unknown) => (email == null ? null : { name: String(name ?? ""), email: String(email) });

// A refusal found inside a transaction: everything done in it is undone
class Rejected extends Error {
  readonly status: number;
  readonly code: string;
  constructor(status: number, code: string) {
    super(code);
    this.status = status;
    this.code = code;
  }
}

type Official = { id: number; category_id: number; share_class_id: number | null; title: string; as_of: unknown; document_id: number; archived_at: unknown };

// The sender's own file, uploaded on this fund and attached to nothing yet (not even to an
// official document): locked until the end of the transaction
async function takeFile(t: Db, fundId: number, documentId: number, userId: number): Promise<{ id: number; name: string }> {
  const [file] = await t.rows<{ id: number; name: string }>(
    `SELECT d.id, d.name FROM documents d
      WHERE d.id = ? AND d.fund_id = ? AND d.uploaded_by = ? AND d.request_id IS NULL AND d.publication_id IS NULL
        AND NOT EXISTS (SELECT 1 FROM official_documents od WHERE od.document_id = d.id)
      FOR UPDATE`,
    [documentId, fundId, userId],
  );
  if (!file) throw new Rejected(400, "invalid_official_file");
  return { id: Number(file.id), name: file.name };
}

// A category in use, common or the fund's own; none given: « Autres »
async function categoryFor(t: Db, fundId: number, categoryId: number | null): Promise<{ id: number; name: string }> {
  const [row] =
    categoryId === null
      ? await t.rows<{ id: number; name: string }>("SELECT id, name FROM document_categories WHERE fund_id IS NULL AND is_default ORDER BY id LIMIT 1")
      : await t.rows<{ id: number; name: string }>("SELECT id, name FROM document_categories WHERE id = ? AND active AND (fund_id IS NULL OR fund_id = ?)", [
          categoryId,
          fundId,
        ]);
  if (!row) throw new Rejected(400, "invalid_document_category");
  return { id: Number(row.id), name: row.name };
}

// An open share class of the fund, or none
async function shareClassFor(t: Db, fundId: number, shareClassId: number | null): Promise<number | null> {
  if (shareClassId === null) return null;
  const [row] = await t.rows("SELECT id FROM fund_share_classes WHERE id = ? AND fund_id = ? AND active", [shareClassId, fundId]);
  if (!row) throw new Rejected(400, "invalid_share_class");
  return shareClassId;
}

async function insertOfficial(
  t: Db,
  v: { fundId: number; categoryId: number; shareClassId: number | null; documentId: number; title: string; asOf: string; replacesId: number | null; userId: number },
): Promise<number> {
  await t.run(
    `INSERT INTO official_documents (fund_id, category_id, share_class_id, document_id, title, as_of, replaces_id, created_by)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
    [v.fundId, v.categoryId, v.shareClassId, v.documentId, v.title, v.asOf, v.replacesId, v.userId],
  );
  const [row] = await t.rows<{ id: number }>("SELECT LAST_INSERT_ID() AS id");
  return Number(row!.id);
}

// A business event (the outbox): ids and short facts only, never the document itself
const event = (t: Db, type: string, fundId: number, authorId: number, detail: Record<string, unknown>) =>
  t.run("INSERT INTO events (type, fund_id, request_id, author_id, detail) VALUES (?, ?, NULL, ?, ?)", [type, fundId, authorId, JSON.stringify(detail)]);

export function officialDocumentRoutes(db: Db | null): Router {
  const router = Router({ mergeParams: true });
  router.use(signedIn);

  // The fund of the URL as the user may see it, or null after answering 404 (an attempt on an
  // existing fund they cannot see is recorded)
  async function rightsOf(db: Db, req: Request, res: Response): Promise<(OfficialRights & { fundId: number }) | null> {
    const fundId = idOf((req.params as Record<string, string>).id);
    const rights = fundId ? await officialDocumentRights(db, userOf(res)!, fundId) : null;
    if (rights?.fund) return { ...rights, fundId: fundId! };
    if (rights?.exists) await recordDenied(db, req, res, { object: { type: "fund", id: fundId! }, fundId, reason: "not_a_member" });
    fail(res, 404, "not_found");
    return null;
  }

  // Refused, and recorded: an action this user may not do on a fund they see
  async function refuse(db: Db, req: Request, res: Response, fundId: number, reason: "manager_only" | "organise_only") {
    await recordDenied(db, req, res, { object: { type: "fund", id: fundId }, fundId, reason });
    fail(res, 403, reason);
  }

  const trace = (t: Db, req: Request, res: Response, action: string, object: { type: string; id: number }, fundId: number, detail: Record<string, unknown>) =>
    audit(t, { action, actor: actorOf(res), ip: ipOf(req), object, fundId, detail });

  // Runs a transaction; a Rejected answers its error, anything else goes on up
  async function inTx(res: Response, work: () => Promise<void>) {
    try {
      await work();
    } catch (err) {
      if (err instanceof Rejected) return fail(res, err.status, err.code);
      throw err;
    }
  }

  router.get("/official-documents", async (req, res) => {
    if (!db) return unavailable(res);
    const r = await rightsOf(db, req, res);
    if (!r) return;
    const withArchived = req.query.archived === "1" && r.seesArchived;
    const [categories, documents, shareClasses] = await Promise.all([
      db.rows<Row>("SELECT id, fund_id, name, position, active, is_default FROM document_categories WHERE fund_id IS NULL OR fund_id = ? ORDER BY position, name", [
        r.fundId,
      ]),
      db.rows<Row>(
        `SELECT od.id, od.document_id, od.category_id, od.share_class_id, od.title, od.as_of, od.replaces_id, od.created_at, od.archived_at,
                d.name AS file_name, d.content_type, d.size,
                cu.name AS created_by_name, cu.email AS created_by_email, au.name AS archived_by_name, au.email AS archived_by_email
           FROM official_documents od JOIN documents d ON d.id = od.document_id
           JOIN users cu ON cu.id = od.created_by
           LEFT JOIN users au ON au.id = od.archived_by
          WHERE od.fund_id = ? ${withArchived ? "" : "AND od.archived_at IS NULL"}
          ORDER BY od.as_of DESC, od.id DESC
          LIMIT 2000`,
        [r.fundId],
      ),
      db.rows<Row>("SELECT id, name, isin, active FROM fund_share_classes WHERE fund_id = ? ORDER BY active DESC, name", [r.fundId]),
    ]);
    res.json({
      categories: categories.map((c) => ({
        id: Number(c.id),
        name: String(c.name),
        own: c.fund_id != null, // the fund's own, not a common one
        active: Boolean(c.active),
        isDefault: Boolean(c.is_default),
      })),
      documents: documents.map((d) => ({
        id: Number(d.id),
        documentId: Number(d.document_id),
        categoryId: Number(d.category_id),
        shareClassId: d.share_class_id == null ? null : Number(d.share_class_id),
        title: String(d.title),
        asOf: dayText(d.as_of),
        replacesId: d.replaces_id == null ? null : Number(d.replaces_id),
        fileName: String(d.file_name),
        contentType: String(d.content_type),
        size: Number(d.size),
        createdAt: iso(d.created_at),
        createdBy: by(d.created_by_name, d.created_by_email),
        archivedAt: iso(d.archived_at),
        archivedBy: by(d.archived_by_name, d.archived_by_email),
      })),
      shareClasses: shareClasses.map((s) => ({ id: Number(s.id), name: String(s.name), isin: String(s.isin), active: Boolean(s.active) })),
      canDeposit: r.canDeposit,
      canOrganise: r.canOrganise,
      seesArchived: r.seesArchived,
    });
  });

  // Publish files already uploaded, all or none: the depositor chooses each one's category
  router.post("/official-documents", async (req, res) => {
    if (!db) return unavailable(res);
    const r = await rightsOf(db, req, res);
    if (!r) return;
    if (!r.canDeposit) return refuse(db, req, res, r.fundId, "manager_only");
    const parsed = parsePublish(req.body);
    if (!parsed.ok) return fail(res, 400, parsed.error);
    const userId = userOf(res)!.id;
    const today = parisToday();

    await inTx(res, async () => {
      const ids = await db.tx(async (t) => {
        const created: number[] = [];
        for (const item of parsed.value) {
          const file = await takeFile(t, r.fundId, item.documentId, userId);
          const category = await categoryFor(t, r.fundId, item.categoryId);
          const shareClassId = await shareClassFor(t, r.fundId, item.shareClassId);
          const title = item.title ?? file.name;
          const asOf = item.asOf ?? today;
          const id = await insertOfficial(t, { fundId: r.fundId, categoryId: category.id, shareClassId, documentId: file.id, title, asOf, replacesId: null, userId });
          await trace(t, req, res, "official_document.published", { type: "official_document", id }, r.fundId, {
            title,
            category: category.name,
            asOf,
            shareClassId,
            documentId: file.id,
          });
          await event(t, "official_document.published", r.fundId, userId, { officialDocumentId: id, documentId: file.id, categoryId: category.id, shareClassId });
          created.push(id);
        }
        return created;
      });
      res.status(201).json({ ids });
    });
  });

  // The document in force with this id on the fund, locked, or a 404
  async function current(t: Db, fundId: number, rawId: unknown): Promise<Official> {
    const id = idOf(rawId);
    const [doc] = id
      ? await t.rows<Official>(
          "SELECT id, category_id, share_class_id, title, as_of, document_id, archived_at FROM official_documents WHERE id = ? AND fund_id = ? FOR UPDATE",
          [id, fundId],
        )
      : [];
    if (!doc || doc.archived_at != null) throw new Rejected(404, "not_found");
    return { ...doc, id: Number(doc.id), category_id: Number(doc.category_id), share_class_id: doc.share_class_id == null ? null : Number(doc.share_class_id) };
  }

  // Change a document: its title, date, share class, for the managers following the fund
  // (canDeposit); its category (moving it), for its organisers. An organiser who is not one of the
  // managers (an administrator) only moves it.
  router.post("/official-documents/:docId", async (req, res) => {
    if (!db) return unavailable(res);
    const r = await rightsOf(db, req, res);
    if (!r) return;
    if (!r.canDeposit && !r.canOrganise) return refuse(db, req, res, r.fundId, "manager_only");
    const parsed = parseEdit(req.body);
    if (!parsed.ok) return fail(res, 400, parsed.error);
    const edit = parsed.value;
    if (!r.canDeposit && (edit.title !== undefined || edit.asOf !== undefined || edit.shareClassId !== undefined)) {
      return refuse(db, req, res, r.fundId, "manager_only");
    }
    if (edit.categoryId !== undefined && !r.canOrganise) {
      // Only a move needs it: a depositor sending the same category changes nothing there
      const [doc] = await db.rows<{ category_id: number }>("SELECT category_id FROM official_documents WHERE id = ? AND fund_id = ?", [
        idOf(req.params.docId) ?? 0,
        r.fundId,
      ]);
      if (doc && Number(doc.category_id) !== edit.categoryId) return refuse(db, req, res, r.fundId, "organise_only");
    }

    await inTx(res, async () => {
      await db.tx(async (t) => {
        const doc = await current(t, r.fundId, req.params.docId);
        const before: Record<string, unknown> = {};
        const after: Record<string, unknown> = {};
        const sets: string[] = [];
        const params: unknown[] = [];
        const change = (column: string, key: string, was: unknown, now: unknown) => {
          if (was === now) return;
          before[key] = was;
          after[key] = now;
          sets.push(`${column} = ?`);
          params.push(now);
        };
        if (edit.categoryId !== undefined) change("category_id", "categoryId", doc.category_id, (await categoryFor(t, r.fundId, edit.categoryId)).id);
        if (edit.shareClassId !== undefined) change("share_class_id", "shareClassId", doc.share_class_id, await shareClassFor(t, r.fundId, edit.shareClassId));
        if (edit.title !== undefined) change("title", "title", doc.title, edit.title);
        if (edit.asOf !== undefined) change("as_of", "asOf", dayText(doc.as_of), edit.asOf);
        if (sets.length === 0) return;
        await t.run(`UPDATE official_documents SET ${sets.join(", ")}, updated_at = UTC_TIMESTAMP() WHERE id = ?`, [...params, doc.id]);
        await trace(t, req, res, "official_document.updated", { type: "official_document", id: doc.id }, r.fundId, { before, after });
      });
      res.status(204).end();
    });
  });

  // A new version: the file replaces the document in force, which is archived (kept, linked)
  router.post("/official-documents/:docId/replace", async (req, res) => {
    if (!db) return unavailable(res);
    const r = await rightsOf(db, req, res);
    if (!r) return;
    if (!r.canDeposit) return refuse(db, req, res, r.fundId, "manager_only");
    const b = (req.body ?? {}) as Record<string, unknown>;
    const parsed = parsePublish({ items: [{ documentId: b.documentId, title: b.title, asOf: b.asOf }] });
    if (!parsed.ok) return fail(res, 400, parsed.error);
    const item = parsed.value[0]!;
    const userId = userOf(res)!.id;

    await inTx(res, async () => {
      const id = await db.tx(async (t) => {
        const old = await current(t, r.fundId, req.params.docId);
        const file = await takeFile(t, r.fundId, item.documentId, userId);
        const title = item.title ?? file.name;
        const asOf = item.asOf ?? parisToday();
        const newId = await insertOfficial(t, {
          fundId: r.fundId,
          categoryId: old.category_id,
          shareClassId: old.share_class_id,
          documentId: file.id,
          title,
          asOf,
          replacesId: old.id,
          userId,
        });
        await t.run("UPDATE official_documents SET archived_at = UTC_TIMESTAMP(), archived_by = ?, updated_at = UTC_TIMESTAMP() WHERE id = ?", [userId, old.id]);
        await trace(t, req, res, "official_document.replaced", { type: "official_document", id: newId }, r.fundId, {
          replacedId: old.id,
          before: { title: old.title, asOf: dayText(old.as_of), documentId: Number(old.document_id) },
          after: { title, asOf, documentId: file.id },
        });
        await event(t, "official_document.published", r.fundId, userId, {
          officialDocumentId: newId,
          documentId: file.id,
          categoryId: old.category_id,
          shareClassId: old.share_class_id,
          replacesId: old.id,
        });
        await event(t, "official_document.archived", r.fundId, userId, { officialDocumentId: old.id, replacedBy: newId });
        return newId;
      });
      res.status(201).json({ id });
    });
  });

  // Withdraw a document without replacing it: archived, kept, seen by the managers only
  router.post("/official-documents/:docId/archive", async (req, res) => {
    if (!db) return unavailable(res);
    const r = await rightsOf(db, req, res);
    if (!r) return;
    if (!r.canDeposit) return refuse(db, req, res, r.fundId, "manager_only");
    const userId = userOf(res)!.id;

    await inTx(res, async () => {
      await db.tx(async (t) => {
        const doc = await current(t, r.fundId, req.params.docId);
        await t.run("UPDATE official_documents SET archived_at = UTC_TIMESTAMP(), archived_by = ?, updated_at = UTC_TIMESTAMP() WHERE id = ?", [userId, doc.id]);
        await trace(t, req, res, "official_document.archived", { type: "official_document", id: doc.id }, r.fundId, { title: doc.title });
        await event(t, "official_document.archived", r.fundId, userId, { officialDocumentId: doc.id });
      });
      res.status(204).end();
    });
  });

  // --- The fund's own categories (the common ones: the administration, routes/document-categories.ts)

  // A name already used by a common category or one of the fund's own (case and accents ignored)
  async function nameTaken(t: Db, fundId: number, name: string, exceptId: number | null): Promise<boolean> {
    const rows = await t.rows<{ id: number }>("SELECT id FROM document_categories WHERE name = ? AND (fund_id IS NULL OR fund_id = ?)", [name, fundId]);
    return rows.some((row) => Number(row.id) !== exceptId);
  }

  router.post("/document-categories", async (req, res) => {
    if (!db) return unavailable(res);
    const r = await rightsOf(db, req, res);
    if (!r) return;
    if (!r.canOrganise) return refuse(db, req, res, r.fundId, "organise_only");
    const parsed = parseCategory(req.body, true);
    if (!parsed.ok) return fail(res, 400, parsed.error);
    const name = parsed.value.name!;

    await inTx(res, async () => {
      const id = await db.tx(async (t) => {
        await t.rows("SELECT id FROM funds WHERE id = ? FOR UPDATE", [r.fundId]); // one new category at a time on a fund
        if (await nameTaken(t, r.fundId, name, null)) throw new Rejected(409, "category_taken");
        await t.run("INSERT INTO document_categories (fund_id, name, created_by) VALUES (?, ?, ?)", [r.fundId, name, userOf(res)!.id]);
        const [row] = await t.rows<{ id: number }>("SELECT LAST_INSERT_ID() AS id");
        const newId = Number(row!.id);
        await trace(t, req, res, "document_category.created", { type: "document_category", id: newId }, r.fundId, { name });
        return newId;
      });
      res.status(201).json({ id });
    });
  });

  router.post("/document-categories/:categoryId", async (req, res) => {
    if (!db) return unavailable(res);
    const r = await rightsOf(db, req, res);
    if (!r) return;
    if (!r.canOrganise) return refuse(db, req, res, r.fundId, "organise_only");
    const parsed = parseCategory(req.body, false);
    if (!parsed.ok) return fail(res, 400, parsed.error);
    const change = parsed.value;
    const categoryId = idOf(req.params.categoryId);

    await inTx(res, async () => {
      await db.tx(async (t) => {
        const [category] = categoryId
          ? await t.rows<{ name: string; active: number }>("SELECT name, active FROM document_categories WHERE id = ? AND fund_id = ? FOR UPDATE", [
              categoryId,
              r.fundId,
            ])
          : [];
        if (!category) throw new Rejected(404, "not_found");
        if (change.name !== undefined && (await nameTaken(t, r.fundId, change.name, categoryId))) throw new Rejected(409, "category_taken");
        const after = { name: change.name ?? category.name, active: change.active ?? Boolean(category.active) };
        await t.run("UPDATE document_categories SET name = ?, active = ?, updated_at = UTC_TIMESTAMP() WHERE id = ?", [after.name, after.active, categoryId]);
        await trace(t, req, res, "document_category.updated", { type: "document_category", id: categoryId! }, r.fundId, {
          before: { name: category.name, active: Boolean(category.active) },
          after,
        });
      });
      res.status(204).end();
    });
  });

  return router;
}
