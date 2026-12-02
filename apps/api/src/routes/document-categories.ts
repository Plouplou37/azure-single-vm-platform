// The common categories of official documents (every fund has them), for platform administrators
// (auditors read them; mounted behind adminOnly in app.ts): list, add, rename, deactivate, order.
// « Autres » (is_default) receives the documents deposited without a category: it is never
// deactivated and stays last. A fund's own categories: routes/official-documents.ts.
// Every change is audited in the same transaction.
import { Router, type Request, type Response } from "express";
import { audit } from "../audit.ts";
import type { Db } from "../db.ts";
import { parseCategory } from "../officialDocuments.ts";
import { actorOf, fail, idOf, ipOf, unavailable, userOf } from "./helpers.ts";

type CategoryRow = { id: number; name: string; position: number; active: number; is_default: number };

export function documentCategoryRoutes(db: Db | null): Router {
  const router = Router();

  const trace = (t: Db, req: Request, res: Response, action: string, id: number, detail: Record<string, unknown>) =>
    audit(t, { action, actor: actorOf(res), ip: ipOf(req), object: { type: "document_category", id }, detail });

  // A name used by any category, common or a fund's own: a fund would see it twice
  const nameTaken = async (t: Db, name: string, exceptId: number | null) =>
    (await t.rows<{ id: number }>("SELECT id FROM document_categories WHERE name = ?", [name])).some((r) => Number(r.id) !== exceptId);

  router.get("/document-categories", async (_req, res) => {
    if (!db) return unavailable(res);
    const rows = await db.rows<CategoryRow & { documents: number }>(
      `SELECT c.id, c.name, c.position, c.active, c.is_default,
              (SELECT COUNT(*) FROM official_documents od WHERE od.category_id = c.id AND od.archived_at IS NULL) AS documents
         FROM document_categories c
        WHERE c.fund_id IS NULL
        ORDER BY c.position, c.name`,
    );
    res.json(
      rows.map((c) => ({ id: Number(c.id), name: c.name, active: Boolean(c.active), isDefault: Boolean(c.is_default), documents: Number(c.documents) })),
    );
  });

  // A new common category: after the others, before « Autres »
  router.post("/document-categories", async (req, res) => {
    if (!db) return unavailable(res);
    const parsed = parseCategory(req.body, true);
    if (!parsed.ok) return fail(res, 400, parsed.error);
    const name = parsed.value.name!;
    const id = await db.tx(async (t) => {
      const others = await t.rows<{ position: number }>("SELECT position FROM document_categories WHERE fund_id IS NULL AND NOT is_default FOR UPDATE");
      if (await nameTaken(t, name, null)) return null;
      const position = Math.max(0, ...others.map((o) => Number(o.position))) + 10;
      await t.run("INSERT INTO document_categories (fund_id, name, position, created_by) VALUES (NULL, ?, ?, ?)", [name, position, userOf(res)!.id]);
      const [row] = await t.rows<{ id: number }>("SELECT LAST_INSERT_ID() AS id");
      const newId = Number(row!.id);
      await trace(t, req, res, "document_category.created", newId, { name, common: true });
      return newId;
    });
    if (id === null) return fail(res, 409, "category_taken");
    res.status(201).json({ id });
  });

  // Rename, or deactivate / reactivate (« Autres » stays active)
  router.post("/document-categories/:id", async (req, res) => {
    if (!db) return unavailable(res);
    const id = idOf(req.params.id);
    if (id === null) return fail(res, 404, "not_found");
    const parsed = parseCategory(req.body, false);
    if (!parsed.ok) return fail(res, 400, parsed.error);
    const change = parsed.value;
    const result = await db.tx(async (t) => {
      const [category] = await t.rows<CategoryRow>("SELECT id, name, position, active, is_default FROM document_categories WHERE id = ? AND fund_id IS NULL FOR UPDATE", [id]);
      if (!category) return "not_found";
      if (change.active === false && Number(category.is_default)) return "default_category";
      if (change.name !== undefined && (await nameTaken(t, change.name, id))) return "category_taken";
      const after = { name: change.name ?? category.name, active: change.active ?? Boolean(category.active) };
      await t.run("UPDATE document_categories SET name = ?, active = ?, updated_at = UTC_TIMESTAMP() WHERE id = ?", [after.name, after.active, id]);
      await trace(t, req, res, "document_category.updated", id, { before: { name: category.name, active: Boolean(category.active) }, after });
      return "done";
    });
    if (result === "not_found") return fail(res, 404, result);
    if (result === "category_taken") return fail(res, 409, result);
    if (result === "default_category") return fail(res, 400, result);
    res.status(204).end();
  });

  // Move a common category up or down among the others (« Autres » stays last)
  router.post("/document-categories/:id/move", async (req, res) => {
    if (!db) return unavailable(res);
    const id = idOf(req.params.id);
    const direction = (req.body as Record<string, unknown> | undefined)?.direction;
    if (id === null) return fail(res, 404, "not_found");
    if (direction !== "up" && direction !== "down") return fail(res, 400, "invalid_request");
    const found = await db.tx(async (t) => {
      const list = await t.rows<CategoryRow>(
        "SELECT id, name, position, active, is_default FROM document_categories WHERE fund_id IS NULL AND NOT is_default ORDER BY position, name FOR UPDATE",
      );
      const index = list.findIndex((c) => Number(c.id) === id);
      if (index < 0) return false;
      const other = list[direction === "up" ? index - 1 : index + 1];
      if (!other) return true; // already first or last
      // Positions renumbered 10, 20, 30… with the two swapped: no tie can block a move
      const order = list.map((c) => Number(c.id));
      [order[index], order[direction === "up" ? index - 1 : index + 1]] = [Number(other.id), id];
      for (const [i, categoryId] of order.entries()) await t.run("UPDATE document_categories SET position = ? WHERE id = ?", [(i + 1) * 10, categoryId]);
      await trace(t, req, res, "document_category.moved", id, { name: list[index]!.name, direction });
      return true;
    });
    if (!found) return fail(res, 404, "not_found");
    res.status(204).end();
  });

  return router;
}
