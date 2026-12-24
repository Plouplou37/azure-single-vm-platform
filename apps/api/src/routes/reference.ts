// Reference data, for platform administrators (auditors read it; mounted behind adminOnly in app.ts):
// organisations, ranges of funds (« gammes ») and their funds, the organisations linked to each range
// (managing or advising it), who follows it and its lead managers (docs/roles-and-rights.md: access
// is given per range, and opens every fund of it). Every change is written to the audit trail in
// the same transaction.
import { Router, type RequestHandler } from "express";
import { currentAccess, dayBefore, parisToday, unfinishedAccess, type Level, type Side } from "../access.ts";
import { audit } from "../audit.ts";
import type { Db } from "../db.ts";
import { parseContact, parseFundLink, parseLeads, parseShareClass, type ShareClass } from "../funds.ts";
import { dayText, endAccess } from "./access-periods.ts";
import { follow, setLeads } from "./fund-members.ts";
import { actorOf, fail, field, idOf, ipOf, nameOf, unavailable, userOf } from "./helpers.ts";

type Options = { db: Db | null };

const ORGANISATION_TYPES = ["cgp", "management_company"] as const;
type OrganisationType = (typeof ORGANISATION_TYPES)[number];

// MySQL refuses a second row with the same unique name
const isDuplicate = (err: unknown) => (err as { code?: string } | null)?.code === "ER_DUP_ENTRY";

// Which unique key a duplicate hit: MySQL names it in its message ("… for key 'table.key_name'")
const duplicateKey = (err: unknown, key: string) => String((err as { message?: unknown } | null)?.message ?? "").includes(key);

type ShareClassRow = { id: number; name: string; isin: string; bloomberg_ticker: string | null; currency: string; active: number };

const shareClassOf = (r: ShareClassRow) => ({
  id: Number(r.id),
  name: r.name,
  isin: r.isin,
  bloombergTicker: r.bloomberg_ticker ?? null,
  currency: r.currency,
  active: Boolean(r.active),
});

// An archived range's name: its own, marked, with its id so that it never collides (200 characters at most)
export const archivedName = (name: string, id: number) => {
  const mark = ` (supprimée, n° ${id})`;
  return `${name.slice(0, 200 - mark.length)}${mark}`;
};

const shareClassDetail = (s: ShareClass) => ({ name: s.name, isin: s.isin, bloombergTicker: s.bloombergTicker, currency: s.currency, active: s.active });

export function referenceRoutes({ db }: Options): Router {
  const router = Router();

  // --- Organisations

  router.get("/organisations", async (_req, res) => {
    if (!db) return unavailable(res);
    const rows = await db.rows<{ id: number; name: string; type: OrganisationType; active: number; members: number }>(
      `SELECT o.id, o.name, o.type, o.active, COUNT(u.id) AS members
         FROM organisations o LEFT JOIN users u ON u.organisation_id = o.id AND u.active
        GROUP BY o.id, o.name, o.type, o.active
        ORDER BY o.active DESC, o.name`,
    );
    res.json(
      rows.map((r) => ({
        id: Number(r.id),
        name: r.name,
        type: r.type,
        active: Boolean(r.active),
        members: Number(r.members),
      })),
    );
  });

  // Create (no id), or rename / change type (with id)
  const saveOrganisation =
    (create: boolean): RequestHandler =>
    async (req, res) => {
      if (!db) return unavailable(res);
      const id = create ? null : idOf(req.params.id);
      if (!create && id === null) return fail(res, 404, "not_found");
      const name = nameOf(req.body);
      const type = field(req.body, "type") as OrganisationType;
      if (!name) return fail(res, 400, "invalid_name");
      if (!ORGANISATION_TYPES.includes(type)) return fail(res, 400, "invalid_type");

      try {
        const result = await db.tx(async (t) => {
          if (create) {
            await t.run("INSERT INTO organisations (name, type) VALUES (?, ?)", [name, type]);
            const [row] = await t.rows<{ id: number }>("SELECT id FROM organisations WHERE name = ?", [name]);
            const newId = Number(row!.id);
            await audit(t, { action: "organisation.created", actor: actorOf(res), ip: ipOf(req), object: { type: "organisation", id: newId }, detail: { name, type } });
            return newId;
          }
          const [before] = await t.rows<{ name: string; type: string }>("SELECT name, type FROM organisations WHERE id = ? FOR UPDATE", [id]);
          if (!before) return null;
          // Only a management company manages a fund: one that does cannot become a CGP firm
          if (type !== "management_company" && before.type === "management_company") {
            const [manages] = await t.rows("SELECT range_id FROM range_organisations WHERE organisation_id = ? AND side = 'manager' LIMIT 1", [id]);
            if (manages) return "manages_funds";
          }
          await t.run("UPDATE organisations SET name = ?, type = ? WHERE id = ?", [name, type, id]);
          await audit(t, {
            action: "organisation.updated",
            actor: actorOf(res),
            ip: ipOf(req),
            object: { type: "organisation", id: id! },
            detail: { before: { name: before.name, type: before.type }, after: { name, type } },
          });
          return id!;
        });
        if (result === null) return fail(res, 404, "not_found");
        if (result === "manages_funds") return fail(res, 409, "organisation_manages_funds");
        res.status(create ? 201 : 200).json({ id: result });
      } catch (err) {
        if (isDuplicate(err)) return fail(res, 409, "name_taken");
        throw err;
      }
    };

  router.post("/organisations", saveOrganisation(true));
  router.post("/organisations/:id", saveOrganisation(false));

  // Deactivate (its accounts are signed out and can no longer sign in; nothing deleted) or reactivate
  router.post("/organisations/:id/active", async (req, res) => {
    if (!db) return unavailable(res);
    const id = idOf(req.params.id);
    if (id === null) return fail(res, 404, "not_found");
    const active = (req.body as { active?: unknown } | undefined)?.active;
    if (typeof active !== "boolean") return fail(res, 400, "invalid_request");
    if (!active && userOf(res)!.organisationId === id) return fail(res, 400, "not_on_yourself");

    const found = await db.tx(async (t) => {
      const n = await t.run("UPDATE organisations SET active = ? WHERE id = ?", [active, id]);
      if (!n) return false;
      if (!active) {
        await t.run("DELETE s FROM sessions s JOIN users u ON u.id = s.user_id WHERE u.organisation_id = ?", [id]);
        // Their activation or reset links too (an old one would work again after a reactivation)
        await t.run(
          "UPDATE account_tokens a JOIN users u ON u.id = a.user_id SET a.used_at = UTC_TIMESTAMP() WHERE u.organisation_id = ? AND a.used_at IS NULL",
          [id],
        );
      }
      await audit(t, {
        action: active ? "organisation.reactivated" : "organisation.deactivated",
        actor: actorOf(res),
        ip: ipOf(req),
        object: { type: "organisation", id },
      });
      return true;
    });
    if (!found) return fail(res, 404, "not_found");
    res.status(204).end();
  });

  // --- Ranges of funds (« gammes »): management company > range > funds. Access is given per range.

  // Every range, with its funds, the organisation managing it and how many people follow it on each side
  router.get("/ranges", async (_req, res) => {
    if (!db) return unavailable(res);
    const [ranges, funds] = await Promise.all([
      db.rows<{ id: number; name: string; manager: string | null; advisers: number; managers: number }>(
        `SELECT fr.id, fr.name,
                (SELECT o.name FROM range_organisations ro JOIN organisations o ON o.id = ro.organisation_id
                  WHERE ro.range_id = fr.id AND ro.side = 'manager' LIMIT 1) AS manager,
                (SELECT COUNT(*) FROM range_access ra WHERE ra.range_id = fr.id AND ra.side = 'adviser' AND ${currentAccess("ra")}) AS advisers,
                (SELECT COUNT(*) FROM range_access ra WHERE ra.range_id = fr.id AND ra.side = 'manager' AND ${currentAccess("ra")}) AS managers
           FROM fund_ranges fr
          WHERE fr.archived_at IS NULL
          ORDER BY fr.name
          LIMIT 5000`,
      ),
      db.rows<{ id: number; name: string; active: number; range_id: number }>(
        "SELECT id, name, active, range_id FROM funds WHERE range_id IS NOT NULL ORDER BY active DESC, name LIMIT 20000",
      ),
    ]);
    res.json(
      ranges.map((r) => ({
        id: Number(r.id),
        name: r.name,
        manager: r.manager ?? null,
        advisers: Number(r.advisers),
        managers: Number(r.managers),
        funds: funds.filter((f) => Number(f.range_id) === Number(r.id)).map((f) => ({ id: Number(f.id), name: f.name, active: Boolean(f.active) })),
      })),
    );
  });

  // Create (no id) or rename (with id) a range
  const saveRange =
    (create: boolean): RequestHandler =>
    async (req, res) => {
      if (!db) return unavailable(res);
      const id = create ? null : idOf(req.params.id);
      if (!create && id === null) return fail(res, 404, "not_found");
      const name = nameOf(req.body);
      if (!name) return fail(res, 400, "invalid_name");
      try {
        const result = await db.tx(async (t) => {
          if (create) {
            await t.run("INSERT INTO fund_ranges (name) VALUES (?)", [name]);
            const [row] = await t.rows<{ id: number }>("SELECT LAST_INSERT_ID() AS id");
            const newId = Number(row!.id);
            await audit(t, { action: "range.created", actor: actorOf(res), ip: ipOf(req), object: { type: "range", id: newId }, detail: { name } });
            return newId;
          }
          const [before] = await t.rows<{ name: string }>("SELECT name FROM fund_ranges WHERE id = ? AND archived_at IS NULL FOR UPDATE", [id]);
          if (!before) return null;
          await t.run("UPDATE fund_ranges SET name = ? WHERE id = ?", [name, id]);
          await audit(t, {
            action: "range.updated",
            actor: actorOf(res),
            ip: ipOf(req),
            object: { type: "range", id: id! },
            detail: { before: { name: before.name }, after: { name } },
          });
          return id!;
        });
        if (result === null) return fail(res, 404, "not_found");
        res.status(create ? 201 : 200).json({ id: result });
      } catch (err) {
        if (isDuplicate(err)) return fail(res, 409, "name_taken");
        throw err;
      }
    };

  router.post("/ranges", saveRange(true));
  router.post("/ranges/:id", saveRange(false));

  // Delete a range, only once it holds no fund (move them to another range first). Its links go
  // and its accesses in force end (last day yesterday). Followed once: archived, so that its
  // accesses stay as history, and renamed to free its name; never followed: deleted.
  router.post("/ranges/:id/delete", async (req, res) => {
    if (!db) return unavailable(res);
    const id = idOf(req.params.id);
    if (id === null) return fail(res, 404, "not_found");
    const today = parisToday();
    const result = await db.tx(async (t) => {
      const [range] = await t.rows<{ name: string }>("SELECT name FROM fund_ranges WHERE id = ? AND archived_at IS NULL FOR UPDATE", [id]);
      if (!range) return "not_found";
      const [fund] = await t.rows("SELECT id FROM funds WHERE range_id = ? LIMIT 1", [id]);
      if (fund) return "range_has_funds";
      const accessesEnded = await t.run(
        `UPDATE range_access SET ends_on = ?, ended_by = ?, ended_at = UTC_TIMESTAMP()
          WHERE range_id = ? AND ${unfinishedAccess("range_access", today)}`,
        [dayBefore(today), userOf(res)!.id, id],
      );
      const organisationsUnlinked = await t.run("DELETE FROM range_organisations WHERE range_id = ?", [id]);
      const [followed] = await t.rows("SELECT id FROM range_access WHERE range_id = ? LIMIT 1", [id]);
      if (followed) {
        await t.run("UPDATE fund_ranges SET name = ?, archived_at = UTC_TIMESTAMP() WHERE id = ?", [archivedName(range.name, id), id]);
      } else {
        await t.run("DELETE FROM fund_ranges WHERE id = ?", [id]);
      }
      await audit(t, {
        action: "range.deleted",
        actor: actorOf(res),
        ip: ipOf(req),
        object: { type: "range", id },
        detail: { name: range.name, archived: Boolean(followed), accessesEnded, organisationsUnlinked },
      });
      return "done";
    });
    if (result === "not_found") return fail(res, 404, result);
    if (result === "range_has_funds") return fail(res, 409, result);
    res.status(204).end();
  });

  // --- Funds

  // Every fund, with its range (null: created by an older version, to put in one)
  router.get("/funds", async (_req, res) => {
    if (!db) return unavailable(res);
    const rows = await db.rows<{ id: number; name: string; active: number; range_id: number | null; range_name: string | null }>(
      `SELECT f.id, f.name, f.active, f.range_id, fr.name AS range_name
         FROM funds f LEFT JOIN fund_ranges fr ON fr.id = f.range_id
        ORDER BY f.active DESC, f.name`,
    );
    res.json(
      rows.map((r) => ({
        id: Number(r.id),
        name: r.name,
        active: Boolean(r.active),
        range: r.range_id == null ? null : { id: Number(r.range_id), name: String(r.range_name ?? "") },
      })),
    );
  });

  // The range a fund goes in: one that exists (locked, so it cannot change meanwhile), or null
  async function rangeOf(t: Db, raw: unknown): Promise<{ id: number; name: string } | null> {
    const id = idOf(raw);
    if (id === null) return null;
    const [row] = await t.rows<{ id: number; name: string }>("SELECT id, name FROM fund_ranges WHERE id = ? AND archived_at IS NULL FOR UPDATE", [id]);
    return row ? { id: Number(row.id), name: row.name } : null;
  }

  // Create a fund in a range: whoever follows the range sees it at once
  router.post("/funds", async (req, res) => {
    if (!db) return unavailable(res);
    const name = nameOf(req.body);
    if (!name) return fail(res, 400, "invalid_name");
    try {
      const id = await db.tx(async (t) => {
        const range = await rangeOf(t, (req.body as Record<string, unknown> | undefined)?.rangeId);
        if (!range) return null;
        await t.run("INSERT INTO funds (name, range_id) VALUES (?, ?)", [name, range.id]);
        const [row] = await t.rows<{ id: number }>("SELECT id FROM funds WHERE name = ?", [name]);
        const newId = Number(row!.id);
        await audit(t, {
          action: "fund.created",
          actor: actorOf(res),
          ip: ipOf(req),
          object: { type: "fund", id: newId },
          fundId: newId,
          detail: { name, rangeId: range.id, range: range.name },
        });
        return newId;
      });
      if (id === null) return fail(res, 400, "invalid_range");
      res.status(201).json({ id });
    } catch (err) {
      if (isDuplicate(err)) return fail(res, 409, "name_taken");
      throw err;
    }
  });

  // Before moving a fund to another range (the confirmation says it): the conseils it shares with
  // other funds. Moved, such a conseil spans two ranges: read from both, acted on from the range of
  // its first fund (docs/requests.md).
  router.get("/funds/:id/shared-requests", async (req, res) => {
    if (!db) return unavailable(res);
    const id = idOf(req.params.id);
    if (id === null) return fail(res, 404, "not_found");
    const [row] = await db.rows<{ n: number }>(
      `SELECT COUNT(DISTINCT rf.request_id) AS n FROM request_funds rf
        WHERE rf.fund_id = ? AND EXISTS (SELECT 1 FROM request_funds other WHERE other.request_id = rf.request_id AND other.fund_id <> ?)`,
      [id, id],
    );
    res.json({ count: Number(row?.n ?? 0) });
  });

  // Rename, deactivate / reactivate (hidden from its members, nothing deleted), or move to another
  // range (rangeId): from then on, the people following the new range see it, those of the old one
  // no longer do
  router.post("/funds/:id", async (req, res) => {
    if (!db) return unavailable(res);
    const id = idOf(req.params.id);
    if (id === null) return fail(res, 404, "not_found");
    const name = nameOf(req.body);
    const active = (req.body as { active?: unknown } | undefined)?.active;
    const rawRange = (req.body as { rangeId?: unknown } | undefined)?.rangeId;
    if (!name) return fail(res, 400, "invalid_name");
    if (typeof active !== "boolean") return fail(res, 400, "invalid_request");

    try {
      const result = await db.tx(async (t) => {
        const [before] = await t.rows<{ name: string; active: number; range_id: number | null; range_name: string | null }>(
          "SELECT f.name, f.active, f.range_id, fr.name AS range_name FROM funds f LEFT JOIN fund_ranges fr ON fr.id = f.range_id WHERE f.id = ? FOR UPDATE",
          [id],
        );
        if (!before) return "not_found";
        const range = rawRange === undefined ? null : await rangeOf(t, rawRange);
        if (rawRange !== undefined && !range) return "invalid_range";
        const rangeId = range?.id ?? (before.range_id == null ? null : Number(before.range_id));
        await t.run("UPDATE funds SET name = ?, active = ?, range_id = ? WHERE id = ?", [name, active, rangeId, id]);
        const rangeBefore = before.range_id == null ? null : { id: Number(before.range_id), name: before.range_name };
        const rangeAfter = range ? { id: range.id, name: range.name } : rangeBefore;
        await audit(t, {
          action: "fund.updated",
          actor: actorOf(res),
          ip: ipOf(req),
          object: { type: "fund", id },
          fundId: id,
          detail: { before: { name: before.name, active: Boolean(before.active), range: rangeBefore }, after: { name, active, range: rangeAfter } },
        });
        return "done";
      });
      if (result === "not_found") return fail(res, 404, "not_found");
      if (result === "invalid_range") return fail(res, 400, result);
      res.status(204).end();
    } catch (err) {
      if (isDuplicate(err)) return fail(res, 409, "name_taken");
      throw err;
    }
  });

  // --- Fund profile: share classes and contacts (its organisations and lead managers: further down).
  // A fund is known by its name: no code of its own.

  // A share class: added, or changed (name, ISIN, ticker, currency, open or closed). Never deleted.
  // An ISIN already used by another share class, or a name already used in this fund: 409.
  const shareClassTaken = (err: unknown) => (duplicateKey(err, "fund_share_classes_isin") ? "isin_taken" : "share_class_name_taken");

  router.post("/funds/:id/share-classes", async (req, res) => {
    if (!db) return unavailable(res);
    const id = idOf(req.params.id);
    if (id === null) return fail(res, 404, "not_found");
    const parsed = parseShareClass(req.body);
    if (!parsed.ok) return fail(res, 400, parsed.error);
    const s = parsed.value;

    try {
      const shareClassId = await db.tx(async (t) => {
        const [fund] = await t.rows<{ id: number }>("SELECT id FROM funds WHERE id = ?", [id]);
        if (!fund) return null;
        await t.run("INSERT INTO fund_share_classes (fund_id, name, isin, bloomberg_ticker, currency, active) VALUES (?, ?, ?, ?, ?, ?)", [
          id,
          s.name,
          s.isin,
          s.bloombergTicker,
          s.currency,
          s.active,
        ]);
        const [row] = await t.rows<{ id: number }>("SELECT LAST_INSERT_ID() AS id");
        const newId = Number(row!.id);
        await audit(t, {
          action: "fund.share_class_added",
          actor: actorOf(res),
          ip: ipOf(req),
          object: { type: "fund_share_class", id: newId },
          fundId: id,
          detail: shareClassDetail(s),
        });
        return newId;
      });
      if (shareClassId === null) return fail(res, 404, "not_found");
      res.status(201).json({ id: shareClassId });
    } catch (err) {
      if (isDuplicate(err)) return fail(res, 409, shareClassTaken(err));
      throw err;
    }
  });

  router.post("/funds/:id/share-classes/:shareClassId", async (req, res) => {
    if (!db) return unavailable(res);
    const id = idOf(req.params.id);
    const shareClassId = idOf(req.params.shareClassId);
    if (id === null || shareClassId === null) return fail(res, 404, "not_found");
    const parsed = parseShareClass(req.body);
    if (!parsed.ok) return fail(res, 400, parsed.error);
    const s = parsed.value;

    try {
      const found = await db.tx(async (t) => {
        const [before] = await t.rows<ShareClassRow>(
          "SELECT id, name, isin, bloomberg_ticker, currency, active FROM fund_share_classes WHERE id = ? AND fund_id = ? FOR UPDATE",
          [shareClassId, id],
        );
        if (!before) return false;
        await t.run(
          "UPDATE fund_share_classes SET name = ?, isin = ?, bloomberg_ticker = ?, currency = ?, active = ?, updated_at = UTC_TIMESTAMP() WHERE id = ?",
          [s.name, s.isin, s.bloombergTicker, s.currency, s.active, shareClassId],
        );
        await audit(t, {
          action: "fund.share_class_updated",
          actor: actorOf(res),
          ip: ipOf(req),
          object: { type: "fund_share_class", id: shareClassId },
          fundId: id,
          detail: { before: shareClassDetail(shareClassOf(before)), after: shareClassDetail(s) },
        });
        return true;
      });
      if (!found) return fail(res, 404, "not_found");
      res.status(204).end();
    } catch (err) {
      if (isDuplicate(err)) return fail(res, 409, shareClassTaken(err));
      throw err;
    }
  });

  const contactDetail = (c: { name: string; role: string | null; email: string | null; phone: string | null }) => ({
    name: c.name,
    role: c.role,
    email: c.email,
    phone: c.phone,
  });

  router.post("/funds/:id/contacts", async (req, res) => {
    if (!db) return unavailable(res);
    const id = idOf(req.params.id);
    if (id === null) return fail(res, 404, "not_found");
    const parsed = parseContact(req.body);
    if (!parsed.ok) return fail(res, 400, parsed.error);
    const contact = parsed.value;

    const contactId = await db.tx(async (t) => {
      const [fund] = await t.rows<{ id: number }>("SELECT id FROM funds WHERE id = ?", [id]);
      if (!fund) return null;
      await t.run("INSERT INTO fund_contacts (fund_id, name, role, email, phone) VALUES (?, ?, ?, ?, ?)", [
        id,
        contact.name,
        contact.role,
        contact.email,
        contact.phone,
      ]);
      const [row] = await t.rows<{ id: number }>("SELECT LAST_INSERT_ID() AS id");
      const newId = Number(row!.id);
      await audit(t, {
        action: "fund.contact_added",
        actor: actorOf(res),
        ip: ipOf(req),
        object: { type: "fund_contact", id: newId },
        fundId: id,
        detail: contactDetail(contact),
      });
      return newId;
    });
    if (contactId === null) return fail(res, 404, "not_found");
    res.status(201).json({ id: contactId });
  });

  router.post("/funds/:id/contacts/:contactId", async (req, res) => {
    if (!db) return unavailable(res);
    const id = idOf(req.params.id);
    const contactId = idOf(req.params.contactId);
    if (id === null || contactId === null) return fail(res, 404, "not_found");
    const parsed = parseContact(req.body);
    if (!parsed.ok) return fail(res, 400, parsed.error);
    const contact = parsed.value;

    const found = await db.tx(async (t) => {
      const [before] = await t.rows<{ name: string; role: string | null; email: string | null; phone: string | null }>(
        "SELECT name, role, email, phone FROM fund_contacts WHERE id = ? AND fund_id = ? FOR UPDATE",
        [contactId, id],
      );
      if (!before) return false;
      await t.run("UPDATE fund_contacts SET name = ?, role = ?, email = ?, phone = ?, updated_at = UTC_TIMESTAMP() WHERE id = ?", [
        contact.name,
        contact.role,
        contact.email,
        contact.phone,
        contactId,
      ]);
      await audit(t, {
        action: "fund.contact_updated",
        actor: actorOf(res),
        ip: ipOf(req),
        object: { type: "fund_contact", id: contactId },
        fundId: id,
        detail: { before: contactDetail(before), after: contactDetail(contact) },
      });
      return true;
    });
    if (!found) return fail(res, 404, "not_found");
    res.status(204).end();
  });

  router.post("/funds/:id/contacts/:contactId/delete", async (req, res) => {
    if (!db) return unavailable(res);
    const id = idOf(req.params.id);
    const contactId = idOf(req.params.contactId);
    if (id === null || contactId === null) return fail(res, 404, "not_found");

    const found = await db.tx(async (t) => {
      const [before] = await t.rows<{ name: string; role: string | null; email: string | null; phone: string | null }>(
        "SELECT name, role, email, phone FROM fund_contacts WHERE id = ? AND fund_id = ? FOR UPDATE",
        [contactId, id],
      );
      if (!before) return false;
      await t.run("DELETE FROM fund_contacts WHERE id = ?", [contactId]);
      await audit(t, {
        action: "fund.contact_removed",
        actor: actorOf(res),
        ip: ipOf(req),
        object: { type: "fund_contact", id: contactId },
        fundId: id,
        detail: contactDetail(before),
      });
      return true;
    });
    if (!found) return fail(res, 404, "not_found");
    res.status(204).end();
  });

  // --- The map of access: every organisation, account, range and fund (with the ISIN of its share
  // classes, to find it by one), which organisations each range is linked to, and who follows it
  // (accesses in force or starting later), in one answer, for the administration's graph.
  router.get("/access-map", async (_req, res) => {
    if (!db) return unavailable(res);
    const today = parisToday();
    const [organisations, users, ranges, funds, shareClasses, links, accesses] = await Promise.all([
      db.rows<{ id: number; name: string; type: string; active: number }>("SELECT id, name, type, active FROM organisations ORDER BY name LIMIT 5000"),
      db.rows<{ id: number; name: string; email: string; organisation_id: number | null; active: number; is_admin: number; is_auditor: number }>(
        "SELECT id, name, email, organisation_id, active, is_admin, is_auditor FROM users ORDER BY name, email LIMIT 5000",
      ),
      db.rows<{ id: number; name: string }>("SELECT id, name FROM fund_ranges WHERE archived_at IS NULL ORDER BY name LIMIT 5000"),
      db.rows<{ id: number; name: string; active: number; range_id: number | null }>("SELECT id, name, active, range_id FROM funds ORDER BY name LIMIT 5000"),
      db.rows<{ fund_id: number; isin: string }>("SELECT fund_id, isin FROM fund_share_classes ORDER BY fund_id, name LIMIT 20000"),
      db.rows<{ range_id: number; organisation_id: number; side: Side }>(
        "SELECT range_id, organisation_id, side FROM range_organisations ORDER BY range_id, organisation_id LIMIT 20000",
      ),
      db.rows<{ id: number; range_id: number; user_id: number; side: Side; is_lead: number }>(
        `SELECT ra.id, ra.range_id, ra.user_id, ra.side, ra.is_lead
           FROM range_access ra
          WHERE ${unfinishedAccess("ra", today)}
          ORDER BY ra.range_id, ra.side, ra.user_id
          LIMIT 20000`,
      ),
    ]);
    const isins = new Map<number, string[]>();
    for (const s of shareClasses) {
      const fundId = Number(s.fund_id);
      isins.set(fundId, [...(isins.get(fundId) ?? []), s.isin]);
    }
    res.json({
      today,
      organisations: organisations.map((o) => ({ id: Number(o.id), name: o.name, type: o.type, active: Boolean(o.active) })),
      users: users.map((u) => ({
        id: Number(u.id),
        name: u.name,
        email: u.email,
        organisationId: u.organisation_id == null ? null : Number(u.organisation_id),
        active: Boolean(u.active),
        isAdmin: Boolean(u.is_admin),
        isAuditor: Boolean(u.is_auditor),
      })),
      ranges: ranges.map((r) => ({ id: Number(r.id), name: r.name })),
      funds: funds.map((f) => ({
        id: Number(f.id),
        name: f.name,
        active: Boolean(f.active),
        rangeId: f.range_id == null ? null : Number(f.range_id),
        isins: isins.get(Number(f.id)) ?? [],
      })),
      links: links.map((l) => ({ rangeId: Number(l.range_id), organisationId: Number(l.organisation_id), side: l.side })),
      accesses: accesses.map((a) => ({ accessId: Number(a.id), rangeId: Number(a.range_id), userId: Number(a.user_id), side: a.side, lead: Boolean(a.is_lead) })),
    });
  });

  // --- One fund's sheet: its range, its share classes and contacts. Who sees it: its range's page.
  router.get("/funds/:id", async (req, res) => {
    if (!db) return unavailable(res);
    const id = idOf(req.params.id);
    const [fund] = id
      ? await db.rows<{ id: number; name: string; active: number; range_id: number | null; range_name: string | null }>(
          "SELECT f.id, f.name, f.active, f.range_id, fr.name AS range_name FROM funds f LEFT JOIN fund_ranges fr ON fr.id = f.range_id WHERE f.id = ?",
          [id],
        )
      : [];
    if (!fund) return fail(res, 404, "not_found");
    const [contacts, shareClasses] = await Promise.all([
      db.rows<{ id: number; name: string; role: string | null; email: string | null; phone: string | null }>(
        "SELECT id, name, role, email, phone FROM fund_contacts WHERE fund_id = ? ORDER BY id",
        [id],
      ),
      db.rows<ShareClassRow>(
        "SELECT id, name, isin, bloomberg_ticker, currency, active FROM fund_share_classes WHERE fund_id = ? ORDER BY active DESC, name",
        [id],
      ),
    ]);
    res.json({
      id: Number(fund.id),
      name: fund.name,
      active: Boolean(fund.active),
      range: fund.range_id == null ? null : { id: Number(fund.range_id), name: String(fund.range_name ?? "") },
      shareClasses: shareClasses.map(shareClassOf),
      contacts: contacts.map((c) => ({ id: Number(c.id), name: c.name, role: c.role ?? null, email: c.email ?? null, phone: c.phone ?? null })),
    });
  });

  // --- Who is on a range (docs/roles-and-rights.md): the organisations linked to it, and who follows
  // it in each. One range_access row per period of following; at most one unfinished per person.

  // One range's people: its funds, the organisations linked to it (the one managing it first), the
  // user accounts of each with whether they follow the range and lead it, the people following it
  // outside those links ("others": accesses given before the links, to sort out), and the ended accesses.
  router.get("/ranges/:id/access", async (req, res) => {
    if (!db) return unavailable(res);
    const id = idOf(req.params.id);
    const [range] = id ? await db.rows<{ id: number; name: string }>("SELECT id, name FROM fund_ranges WHERE id = ? AND archived_at IS NULL", [id]) : [];
    if (!range) return fail(res, 404, "not_found");
    const today = parisToday();
    const [funds, links, people, rows] = await Promise.all([
      db.rows<{ id: number; name: string; active: number }>("SELECT id, name, active FROM funds WHERE range_id = ? ORDER BY active DESC, name", [id]),
      db.rows<{ organisation_id: number; side: Side; name: string; type: string; active: number }>(
        `SELECT ro.organisation_id, ro.side, o.name, o.type, o.active
           FROM range_organisations ro JOIN organisations o ON o.id = ro.organisation_id
          WHERE ro.range_id = ?
          ORDER BY ro.side = 'manager' DESC, o.name`,
        [id],
      ),
      // The user accounts of those organisations: the people who may follow the range
      db.rows<{ id: number; name: string; email: string; active: number; organisation_id: number }>(
        `SELECT u.id, u.name, u.email, u.active, u.organisation_id FROM users u
          WHERE u.organisation_id IN (SELECT organisation_id FROM range_organisations WHERE range_id = ?)
            AND NOT u.is_admin AND NOT u.is_auditor
          ORDER BY u.name, u.email`,
        [id],
      ),
      db.rows<Record<string, unknown>>(
        `SELECT ra.id AS access_id, u.id, u.name, u.email, u.active, u.organisation_id, o.name AS organisation,
                ra.side, ra.level, ra.is_lead, ra.starts_on, ra.ends_on, ra.added_at, ra.ended_at,
                ab.name AS added_by_name, ab.email AS added_by_email, eb.name AS ended_by_name, eb.email AS ended_by_email,
                ${unfinishedAccess("ra", today)} AS unfinished
           FROM range_access ra JOIN users u ON u.id = ra.user_id
           LEFT JOIN organisations o ON o.id = u.organisation_id
           LEFT JOIN users ab ON ab.id = ra.added_by
           LEFT JOIN users eb ON eb.id = ra.ended_by
          WHERE ra.range_id = ?
          ORDER BY ra.side, u.name, u.email, ra.starts_on DESC
          LIMIT 1000`,
        [id],
      ),
    ]);
    const by = (name: unknown, email: unknown) => (email == null ? null : String(name || email));
    const access = (m: Record<string, unknown>) => ({
      accessId: Number(m.access_id),
      userId: Number(m.id),
      name: m.name,
      email: m.email,
      active: Boolean(m.active),
      organisation: m.organisation ?? null,
      side: m.side as Side,
      level: m.level as Level,
      lead: Boolean(m.is_lead),
      startsOn: dayText(m.starts_on),
      endsOn: m.ends_on == null ? null : dayText(m.ends_on),
      addedAt: m.added_at,
      addedBy: by(m.added_by_name, m.added_by_email),
      endedAt: m.ended_at ?? null,
      endedBy: by(m.ended_by_name, m.ended_by_email),
    });
    const unfinished = rows.filter((m) => Number(m.unfinished));
    const following = new Map(unfinished.map((m) => [Number(m.id), m]));
    const sideOf = new Map(links.map((l) => [Number(l.organisation_id), l.side]));
    res.json({
      id: Number(range.id),
      name: range.name,
      today,
      funds: funds.map((f) => ({ id: Number(f.id), name: f.name, active: Boolean(f.active) })),
      organisations: links.map((l) => ({
        id: Number(l.organisation_id),
        name: l.name,
        type: l.type,
        active: Boolean(l.active),
        side: l.side,
        members: people
          .filter((p) => Number(p.organisation_id) === Number(l.organisation_id))
          .map((p) => {
            const a = following.get(Number(p.id));
            const follows = a !== undefined && a.side === l.side;
            return {
              userId: Number(p.id),
              name: p.name,
              email: p.email,
              active: Boolean(p.active),
              following: follows,
              lead: follows && Boolean(a!.is_lead),
              startsOn: follows ? dayText(a!.starts_on) : null, // later than today: follows from that day
              endsOn: follows && a!.ends_on != null ? dayText(a!.ends_on) : null, // an end set before the links
            };
          }),
      })),
      others: unfinished.filter((m) => sideOf.get(Number(m.organisation_id)) !== m.side).map(access),
      history: rows.filter((m) => !Number(m.unfinished)).map(access), // ended
    });
  });

  // Link an organisation to the range: it manages it (a single one, and a management company only:
  // a CGP firm does not manage funds) or advises it (any type: a management company also advises
  // distributor funds). An administrator then chooses who follows the range among its people.
  router.post("/ranges/:id/organisations", async (req, res) => {
    if (!db) return unavailable(res);
    const rangeId = idOf(req.params.id);
    if (rangeId === null) return fail(res, 404, "not_found");
    const parsed = parseFundLink(req.body);
    if (!parsed.ok) return fail(res, 400, parsed.error);
    const { organisationId, side } = parsed.value;

    const result = await db.tx(async (t) => {
      // The range locked: two links added at the same time cannot both be the manager
      const [range] = await t.rows<{ name: string }>("SELECT name FROM fund_ranges WHERE id = ? AND archived_at IS NULL FOR UPDATE", [rangeId]);
      if (!range) return "not_found";
      const [organisation] = await t.rows<{ name: string; type: string }>("SELECT name, type FROM organisations WHERE id = ? AND active", [organisationId]);
      if (!organisation) return "invalid_organisation";
      if (side === "manager" && organisation.type !== "management_company") return "not_a_management_company";
      const links = await t.rows<{ organisation_id: number; side: Side }>("SELECT organisation_id, side FROM range_organisations WHERE range_id = ?", [rangeId]);
      if (links.some((l) => Number(l.organisation_id) === organisationId)) return "already_linked";
      if (side === "manager" && links.some((l) => l.side === "manager")) return "manager_taken";
      await t.run("INSERT INTO range_organisations (range_id, organisation_id, side, added_by) VALUES (?, ?, ?, ?)", [
        rangeId,
        organisationId,
        side,
        userOf(res)!.id,
      ]);
      await audit(t, {
        action: "range.organisation_linked",
        actor: actorOf(res),
        ip: ipOf(req),
        object: { type: "organisation", id: organisationId },
        detail: { rangeId, range: range.name, organisation: organisation.name, side },
      });
      return "done";
    });
    if (result === "not_found") return fail(res, 404, "not_found");
    if (result === "already_linked" || result === "manager_taken") return fail(res, 409, result);
    if (result !== "done") return fail(res, 400, result);
    res.status(204).end();
  });

  // Unlink an organisation: its people stop following the range today (their rows stay: history)
  router.post("/ranges/:id/organisations/:organisationId/remove", async (req, res) => {
    if (!db) return unavailable(res);
    const rangeId = idOf(req.params.id);
    const organisationId = idOf(req.params.organisationId);
    if (rangeId === null || organisationId === null) return fail(res, 404, "not_found");
    const today = parisToday();

    const found = await db.tx(async (t) => {
      const [link] = await t.rows<{ side: Side; name: string }>(
        `SELECT ro.side, o.name FROM range_organisations ro JOIN organisations o ON o.id = ro.organisation_id
          WHERE ro.range_id = ? AND ro.organisation_id = ? FOR UPDATE`,
        [rangeId, organisationId],
      );
      if (!link) return false;
      const accessesEnded = await t.run(
        `UPDATE range_access ra JOIN users u ON u.id = ra.user_id
            SET ra.ends_on = ?, ra.ended_by = ?, ra.ended_at = UTC_TIMESTAMP()
          WHERE ra.range_id = ? AND u.organisation_id = ? AND ${unfinishedAccess("ra", today)}`,
        [dayBefore(today), userOf(res)!.id, rangeId, organisationId],
      );
      await t.run("DELETE FROM range_organisations WHERE range_id = ? AND organisation_id = ?", [rangeId, organisationId]);
      await audit(t, {
        action: "range.organisation_unlinked",
        actor: actorOf(res),
        ip: ipOf(req),
        object: { type: "organisation", id: organisationId },
        detail: { rangeId, organisation: link.name, side: link.side, accessesEnded },
      });
      return true;
    });
    if (!found) return fail(res, 404, "not_found");
    res.status(204).end();
  });

  // Make a user of a linked organisation follow the range (on their organisation's side)
  router.post("/ranges/:id/followers", async (req, res) => {
    if (!db) return unavailable(res);
    const rangeId = idOf(req.params.id);
    const userId = idOf((req.body as Record<string, unknown> | undefined)?.userId);
    if (rangeId === null) return fail(res, 404, "not_found");
    if (userId === null) return fail(res, 400, "invalid_user");
    const result = await db.tx((t) =>
      follow(t, { rangeId, userId, addedBy: userOf(res)!.id }, (followed) =>
        audit(t, { action: "range.follower_added", actor: actorOf(res), ip: ipOf(req), object: { type: "user", id: userId }, detail: { rangeId, ...followed } }),
      ),
    );
    if (result === "not_found") return fail(res, 404, "not_found");
    if (result === "invalid_user" || result === "organisation_not_linked") return fail(res, 400, result);
    res.status(204).end();
  });

  // Stop following the range, from today: the row stays (history); messages and documents stay
  router.post("/ranges/:id/followers/:userId/remove", async (req, res) => {
    if (!db) return unavailable(res);
    const rangeId = idOf(req.params.id);
    const userId = idOf(req.params.userId);
    if (rangeId === null || userId === null) return fail(res, 404, "not_found");
    const ended = await endAccess(db, { rangeId, userId, side: null, endedBy: userOf(res)!.id }, (t, before) =>
      audit(t, {
        action: "range.follower_removed",
        actor: actorOf(res),
        ip: ipOf(req),
        object: { type: "user", id: userId },
        detail: { rangeId, email: before.email, side: before.side },
      }),
    );
    if (!ended) return fail(res, 404, "not_found");
    res.status(204).end();
  });

  // The range's lead managers: two at most, among the people following it on the manager side
  router.post("/ranges/:id/leads", async (req, res) => {
    if (!db) return unavailable(res);
    const rangeId = idOf(req.params.id);
    if (rangeId === null) return fail(res, 404, "not_found");
    const parsed = parseLeads(req.body);
    if (!parsed.ok) return fail(res, 400, parsed.error);
    const result = await db.tx((t) =>
      setLeads(t, rangeId, parsed.value, (change) =>
        audit(t, { action: "range.leads_changed", actor: actorOf(res), ip: ipOf(req), object: { type: "range", id: rangeId }, detail: change }),
      ),
    );
    if (result === "invalid_lead_manager") return fail(res, 400, result);
    res.status(204).end();
  });

  return router;
}
