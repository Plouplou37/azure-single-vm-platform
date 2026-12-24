// Conseils (requests): list, draft (create, change, send, delete), read, amend (a new version of
// its content), reply, take, close (proposed by the manager side), validate or contest the
// closure (adviser side), reopen. The internal notes and the status changed by hand are
// turned off for now (allowedActions never allows them; their routes stay). Every query goes
// through the access rule (access.ts): a conseil is about one or more funds of the same range
// (request_funds), and whoever sees one of them sees it.
// Every change is written with its event (for notifications) and its audit row, in one transaction.
// A draft is its author's alone: nobody else sees it, it notifies no one, it has no reference yet.
import { Router, type Request, type Response } from "express";
import { currentAccess, seesEverything, visibleRequests, type Level, type Side } from "../access.ts";
import { audit } from "../audit.ts";
import type { Db } from "../db.ts";
import type { Hub } from "../live.ts";
import {
  allowedActions,
  cleanText,
  completeProblem,
  LIMITS,
  OUTCOMES,
  readAmendment,
  readContent,
  referenceOf,
  REQUEST_TYPE,
  statusAfterMessage,
  STATUSES,
  type Actions,
  type Content,
  type Outcome,
  type RequestState,
  type Status,
} from "../requests.ts";
import type { SessionUser } from "../sessions.ts";
import { actorOf, fail, field, idOf, idsOf, idValuesOf, ipOf, recordDenied, signedIn, unavailable, userOf, valuesOf } from "./helpers.ts";
import { markRequestRead } from "./notifications.ts";

const PAGE = 50;
const MAX_DOCUMENTS = 10; // per message

// A change refused once the request is loaded (documents not attachable, draft incomplete):
// thrown inside the transaction, so everything is undone, then answered with its code (400, or
// the status given). hiddenFund: an existing fund the user may not see was named, a refused
// access recorded once the transaction is over (refuse)
class Refused extends Error {
  readonly code: string;
  readonly status: number;
  readonly hiddenFund: number | null;
  constructor(code: string, status = 400, hiddenFund: number | null = null) {
    super(code);
    this.code = code;
    this.status = status;
    this.hiddenFund = hiddenFund;
  }
}

const marks = (n: number) => Array.from({ length: n }, () => "?").join(", ");

// Attaches the sender's documents, uploaded just before on one of the conseil's funds, to the message
async function attachDocuments(t: Db, ids: number[], to: { fundIds: number[]; requestId: number; messageId: number; userId: number }) {
  if (ids.length === 0) return;
  const n = await t.run(
    `UPDATE documents SET request_id = ?, message_id = ?
      WHERE id IN (${marks(ids.length)}) AND uploaded_by = ? AND fund_id IN (${marks(to.fundIds.length)}) AND request_id IS NULL
        AND NOT EXISTS (SELECT 1 FROM official_documents od WHERE od.document_id = documents.id)`,
    [to.requestId, to.messageId, ...ids, to.userId, ...to.fundIds],
  );
  if (n !== ids.length) throw new Refused("invalid_documents");
}

// The next reference of the year, from its counter (incremented in the caller's transaction)
async function nextReference(t: Db): Promise<string> {
  const year = new Date().getUTCFullYear();
  await t.run("INSERT INTO counters (name, value) VALUES (?, LAST_INSERT_ID(1)) ON DUPLICATE KEY UPDATE value = LAST_INSERT_ID(value + 1)", [`CON-${year}`]);
  const [row] = await t.rows<{ n: number }>("SELECT LAST_INSERT_ID() AS n");
  return referenceOf(year, Number(row!.n));
}

// The columns of a request as the pages show it, with the names of its people, its range and the
// reader's current access to it (side and level). Its range is its first fund's (r.fund_id): the
// funds of a conseil are in one range when it is written.
const select = () => `
  SELECT r.id, r.reference, r.fund_id, r.type, r.subject, r.urgency, r.desired_on, r.form, r.draft_message,
         r.status, r.outcome, r.outcome_reason, r.created_at, r.submitted_at, r.updated_at, r.closed_at,
         r.author_id, a.name AS author_name, a.email AS author_email,
         r.assigned_to, m.name AS assignee_name, m.email AS assignee_email,
         f.range_id, fr.name AS range_name,
         fa.side, fa.level
    FROM requests r
    JOIN funds f ON f.id = r.fund_id
    LEFT JOIN fund_ranges fr ON fr.id = f.range_id
    JOIN users a ON a.id = r.author_id
    LEFT JOIN users m ON m.id = r.assigned_to
    LEFT JOIN range_access fa ON fa.range_id = f.range_id AND fa.user_id = ? AND ${currentAccess("fa")}`;

type Row = Record<string, unknown>;
type FundRef = { id: number; name: string };

const iso = (v: unknown) => (v instanceof Date ? v.toISOString() : v == null ? null : String(v));
const day = (v: unknown) => (v instanceof Date ? v.toISOString().slice(0, 10) : v == null ? null : String(v).slice(0, 10));
const person = (id: unknown, name: unknown, email: unknown) =>
  id == null ? null : { id: Number(id), name: String(name ?? ""), email: String(email ?? "") };
const json = (v: unknown) => (typeof v === "string" ? JSON.parse(v) : (v ?? null));

// Which text of its closure (request_closures) each step of a closure shows in the history
const CLOSURE_TEXT: Record<string, string> = {
  "request.close_proposed": "conclusion",
  "request.closed": "conclusion",
  "request.close_contested": "contest_reason",
  "request.reopened": "reopen_reason",
};

// The side the user acts from: none with a read-only access (or none at all)
const actingSide = (r: Row): Side | null => (r.level === "contributor" ? ((r.side as Side | null) ?? null) : null);
const stateOf = (r: Row): RequestState => ({
  status: r.status as Status,
  authorId: Number(r.author_id),
  assignedTo: r.assigned_to == null ? null : Number(r.assigned_to),
});
const actionsFor = (r: Row, user: SessionUser): Actions => allowedActions(stateOf(r), actingSide(r), user.id, user.isAdmin);

// The funds of some conseils, the first one (requests.fund_id) first, then by name
async function fundsOf(db: Db, requests: Row[]): Promise<Map<number, FundRef[]>> {
  const ids = requests.map((r) => Number(r.id));
  const byRequest = new Map<number, FundRef[]>(ids.map((id) => [id, []]));
  if (ids.length === 0) return byRequest;
  const rows = await db.rows<{ request_id: number; id: number; name: string; first: number }>(
    `SELECT rf.request_id, f.id, f.name, f.id = r.fund_id AS first
       FROM request_funds rf JOIN funds f ON f.id = rf.fund_id JOIN requests r ON r.id = rf.request_id
      WHERE rf.request_id IN (${marks(ids.length)})
      ORDER BY first DESC, f.name`,
    ids,
  );
  for (const f of rows) byRequest.get(Number(f.request_id))?.push({ id: Number(f.id), name: f.name });
  return byRequest;
}

function summary(r: Row, funds: FundRef[]) {
  const form = json(r.form) as { kind?: string } | null;
  return {
    id: Number(r.id),
    reference: (r.reference as string | null) ?? null,
    funds,
    range: r.range_id == null ? null : { id: Number(r.range_id), name: String(r.range_name ?? "") },
    kind: form?.kind || null, // the conseils sent before the free lines only
    subject: r.subject,
    urgency: r.urgency ?? "normal",
    desiredOn: day(r.desired_on),
    status: r.status as Status,
    outcome: r.outcome ?? null,
    author: person(r.author_id, r.author_name, r.author_email),
    assignee: person(r.assigned_to, r.assignee_name, r.assignee_email),
    mySide: (r.side as Side | null) ?? null,
    myLevel: (r.level as Level | null) ?? null,
    createdAt: iso(r.created_at),
    submittedAt: iso(r.submitted_at),
    updatedAt: iso(r.updated_at),
    closedAt: iso(r.closed_at),
  };
}

// The content of a draft as stored, in the shape readContent gives
const contentOf = (r: Row, fundIds: number[]): Content => ({
  fundIds,
  subject: String(r.subject ?? ""),
  message: String(r.draft_message ?? ""),
  urgency: (r.urgency as Content["urgency"]) ?? "normal",
  desiredOn: day(r.desired_on),
  form: json(r.form) ?? { lines: [] }, // a former question: no lines
});

type Ref = { fundId: number; requestId: number };

export function requestRoutes(db: Db | null, hub: Hub | null = null, afterChange: () => void = () => {}): Router {
  const router = Router();
  router.use(signedIn);

  // After the change is committed: the notifications, and the open pages of those who see the
  // conseil reload it. A failure here never fails the change itself.
  const announce = (requestId: number) => {
    afterChange();
    if (!db || !hub) return;
    hub.publish(db, { type: "request", id: requestId }).catch((err: unknown) => {
      console.error("Live update not sent:", err instanceof Error ? err.message : err);
    });
  };

  const me = (res: Response) => userOf(res)!;
  const body = (req: Request) => (req.body ?? {}) as Record<string, unknown>;
  // The events envelope keeps one fund: the conseil's first
  const event = (t: Db, type: string, r: Ref, authorId: number, detail?: unknown) =>
    t.run("INSERT INTO events (type, fund_id, request_id, author_id, detail) VALUES (?, ?, ?, ?, ?)", [
      type,
      r.fundId,
      r.requestId,
      authorId,
      detail === undefined ? null : JSON.stringify(detail),
    ]);
  const trace = (t: Db, req: Request, res: Response, action: string, r: Ref, detail?: Record<string, unknown>) =>
    audit(t, { action, actor: actorOf(res), ip: ipOf(req), object: { type: "request", id: r.requestId }, fundId: r.fundId, detail });

  // One request the user can see, locked for the change when forUpdate; null otherwise. An existing
  // request they cannot see (none of its funds) is recorded as a refused access (same answer to the
  // browser). Someone else's draft does not exist for them.
  async function load(t: Db, req: Request, res: Response, id: number, forUpdate = false): Promise<Row | null> {
    const user = me(res);
    const [row] = await t.rows<Row>(`${select()} WHERE r.id = ?${forUpdate ? " FOR UPDATE OF r" : ""}`, [user.id, id]);
    if (!row) return null;
    if (row.status === "draft" && Number(row.author_id) !== user.id) return null;
    const visible = visibleRequests(user, "r");
    const seen = await t.rows(`SELECT r.id FROM requests r WHERE r.id = ? AND ${visible.sql}`, [id, ...visible.params]);
    if (seen.length) return row;
    await recordDenied(t, req, res, { object: { type: "request", id }, fundId: Number(row.fund_id), reason: "not_a_member" });
    return null;
  }

  // The checks before writing on some funds: each one active, in a range the user follows today on
  // the adviser side as a contributor, all in one range. Throws Refused otherwise; returns the
  // range. Only the funds of the ranges the user follows are looked at: an id of another range gets
  // the same answer as a missing one, and reveals nothing (whether it exists, nor its range).
  async function adviserFunds(t: Db, req: Request, res: Response, fundIds: number[]): Promise<number> {
    const user = me(res);
    // Administrators and auditors see the funds without following them: they do not write conseils
    if (seesEverything(user)) throw new Refused("adviser_only", 403);
    const funds = await t.rows<{ id: number; range_id: number; side: Side; level: Level }>(
      `SELECT f.id, f.range_id, fa.side, fa.level FROM funds f
         JOIN range_access fa ON fa.range_id = f.range_id AND fa.user_id = ? AND ${currentAccess("fa")}
        WHERE f.active AND f.id IN (${marks(fundIds.length)})`,
      [user.id, ...fundIds],
    );
    const found = new Set(funds.map((f) => Number(f.id)));
    if (found.size !== fundIds.length) {
      // An existing fund among the others is a refused access, recorded by refuse() once the
      // transaction is over: not in it (the refusal undoes it), nor on db while it is open (that
      // waits for a second connection of the pool while holding one: refusals sent together could
      // take every connection, and the whole API would wait)
      const others = fundIds.filter((id) => !found.has(id));
      const [hidden] = await t.rows<{ id: number }>(`SELECT id FROM funds WHERE id IN (${marks(others.length)}) LIMIT 1`, others);
      throw new Refused("invalid_fund", 400, hidden ? Number(hidden.id) : null);
    }
    const ranges = new Set(funds.map((f) => Number(f.range_id)));
    if (ranges.size > 1) throw new Refused("funds_not_in_one_range");
    const { side, level } = funds[0]!;
    if (side !== "adviser") throw new Refused("adviser_only", 403);
    if (level !== "contributor") throw new Refused("read_only", 403);
    return [...ranges][0]!;
  }

  // The funds of a request: its rows of request_funds replaced, the first one in requests.fund_id
  async function setFunds(t: Db, requestId: number, fundIds: number[]) {
    await t.run("DELETE FROM request_funds WHERE request_id = ?", [requestId]);
    await t.run(`INSERT INTO request_funds (request_id, fund_id) VALUES ${fundIds.map(() => "(?, ?)").join(", ")}`, fundIds.flatMap((f) => [requestId, f]));
    await t.run("UPDATE requests SET fund_id = ? WHERE id = ?", [fundIds[0], requestId]);
  }

  const fundIdsOf = async (t: Db, requestId: number) =>
    (await t.rows<{ fund_id: number }>("SELECT fund_id FROM request_funds WHERE request_id = ? ORDER BY fund_id", [requestId])).map((r) => Number(r.fund_id));

  // Sends a request (new, or a draft): its reference, its first message with its documents, its
  // event. The message is optional: without text nor documents, the thread starts with the content
  // as sent (version 1); documents alone need a message to carry them.
  async function send(t: Db, req: Request, res: Response, requestId: number, content: Content, documents: number[]) {
    const user = me(res);
    const reference = await nextReference(t);
    await t.run(
      `UPDATE requests SET status = 'new', reference = ?, submitted_at = UTC_TIMESTAMP(), updated_at = UTC_TIMESTAMP(), draft_message = NULL
        WHERE id = ?`,
      [reference, requestId],
    );
    if (content.message || documents.length) {
      await t.run("INSERT INTO messages (request_id, author_id, side, body) VALUES (?, ?, 'adviser', ?)", [requestId, user.id, content.message]);
    }
    if (documents.length) {
      const [message] = await t.rows<{ id: number }>("SELECT LAST_INSERT_ID() AS id");
      await attachDocuments(t, documents, { fundIds: content.fundIds, requestId, messageId: Number(message!.id), userId: user.id });
    }
    // The content as sent: version 1, the first block of the thread
    await t.run("INSERT INTO request_versions (request_id, version, form, author_id, side) VALUES (?, 1, ?, ?, 'adviser')", [
      requestId,
      JSON.stringify(content.form),
      user.id,
    ]);
    const ref = { fundId: content.fundIds[0]!, requestId };
    await event(t, "request.created", ref, user.id, { type: REQUEST_TYPE, reference, funds: content.fundIds });
    await trace(t, req, res, "request.created", ref, {
      reference,
      funds: content.fundIds,
      subject: content.subject,
      urgency: content.urgency,
      desiredOn: content.desiredOn,
      form: content.form,
      documents,
    });
    return reference;
  }

  // The status after a message or a change of the content (statusAfterMessage), with its event
  async function followThread(t: Db, row: Row, ref: Ref, userId: number) {
    const state = stateOf(row);
    const next = statusAfterMessage(state, row.side as Side);
    await t.run(`UPDATE requests SET status = ?, assigned_to = IF(?, ?, assigned_to), updated_at = UTC_TIMESTAMP() WHERE id = ?`, [
      next.status,
      next.takenBy === "author",
      userId,
      ref.requestId,
    ]);
    // Taking a request and changing its status: one event says both
    if (next.takenBy) await event(t, "request.taken", ref, userId, { from: state.status, to: next.status });
    else if (next.status !== state.status) await event(t, "request.status_changed", ref, userId, { from: state.status, to: next.status });
  }

  const undoRefused = (err: unknown) => {
    if (err instanceof Refused) return err;
    throw err;
  };

  // Answers a refused change, once its transaction is over: first the refused access it holds, if any
  async function refuse(req: Request, res: Response, refused: Refused) {
    if (refused.hiddenFund !== null) {
      await recordDenied(db!, req, res, { object: { type: "fund", id: refused.hiddenFund }, fundId: refused.hiddenFund, reason: "not_a_member" });
    }
    fail(res, refused.status, refused.code);
  }

  // --- List. Filters, each with one value or several comma-separated (any of them, as a
  // spreadsheet's column filter): status (or "open": every status but closed and draft), fund,
  // range, assignee (me, other, none); q (subject or reference), todo (what waits for me), page;
  // limit (the home page asks for a few).
  router.get("/", async (req, res) => {
    if (!db) return unavailable(res);
    const user = me(res);
    const q = req.query;
    const visible = visibleRequests(user, "r");
    const where: string[] = [visible.sql, "(r.status <> 'draft' OR r.author_id = ?)"];
    const params: unknown[] = [user.id, ...visible.params, user.id];

    const statuses = valuesOf(q.status);
    const fundIds = idValuesOf(q.fund);
    const ranges = idValuesOf(q.range);
    const assignees = valuesOf(q.assignee);
    if (!statuses || !fundIds || !ranges || !assignees) return fail(res, 400, "invalid_filter");
    if (statuses.length === 1 && statuses[0] === "open") where.push("r.status NOT IN ('closed', 'draft')");
    else if (statuses.length) {
      if (statuses.some((s) => !STATUSES.includes(s as Status))) return fail(res, 400, "invalid_filter");
      where.push(`r.status IN (${marks(statuses.length)})`);
      params.push(...statuses);
    }
    if (fundIds.length) {
      where.push(`EXISTS (SELECT 1 FROM request_funds rff WHERE rff.request_id = r.id AND rff.fund_id IN (${marks(fundIds.length)}))`);
      params.push(...fundIds);
    }
    if (ranges.length) {
      // The conseils about funds of these ranges (the left column of a conseil about several funds)
      where.push(
        `EXISTS (SELECT 1 FROM request_funds rfg JOIN funds fg ON fg.id = rfg.fund_id WHERE rfg.request_id = r.id AND fg.range_id IN (${marks(ranges.length)}))`,
      );
      params.push(...ranges);
    }
    if (assignees.length) {
      // Taken by me, by someone else, or by nobody yet
      const taken: string[] = [];
      for (const a of assignees) {
        if (a === "me") taken.push("r.assigned_to = ?");
        else if (a === "other") taken.push("(r.assigned_to IS NOT NULL AND r.assigned_to <> ?)");
        else if (a === "none") taken.push("r.assigned_to IS NULL");
        else return fail(res, 400, "invalid_filter");
        if (a !== "none") params.push(user.id);
      }
      where.push(`(${taken.join(" OR ")})`);
    }
    const search = typeof q.q === "string" ? q.q.trim().slice(0, 100) : "";
    if (search) {
      // By subject or reference; % and _ typed by the user are searched as such
      const pattern = `%${search.replace(/[%_\\]/g, "\\$&")}%`;
      where.push("(r.subject LIKE ? OR r.reference LIKE ?)");
      params.push(pattern, pattern);
    }
    if (q.todo === "1") {
      // Managers: the requests sent or in analysis, whoever took them. Advisers: the requests
      // where the managers are waiting for them, the closures to validate, and their own drafts.
      where.push(`((fa.side = 'manager' AND r.status IN ('new', 'in_progress'))
                   OR (fa.side = 'adviser' AND r.status IN ('waiting_adviser', 'closing', 'draft')))`);
    }
    const page = q.page === undefined ? 0 : Number(q.page);
    const size = q.limit === undefined ? PAGE : Number(q.limit);
    if (!Number.isInteger(page) || page < 0 || page > 10_000 || !Number.isInteger(size) || size < 1 || size > PAGE) {
      return fail(res, 400, "invalid_filter");
    }

    const rows = await db.rows<Row>(
      `${select()} WHERE ${where.join(" AND ")} ORDER BY r.updated_at DESC, r.id DESC LIMIT ${size + 1} OFFSET ${page * size}`,
      params,
    );
    const shown = rows.slice(0, size);
    const funds = await fundsOf(db, shown);
    res.json({ rows: shown.map((r) => summary(r, funds.get(Number(r.id)) ?? [])), more: rows.length > size });
  });

  // --- Create: sent at once, or kept as a draft (body.draft = true). Adviser side only, on one or
  // more funds of a range they follow.
  router.post("/", async (req, res) => {
    if (!db) return unavailable(res);
    const user = me(res);
    const parsed = readContent(req.body);
    if (!parsed.ok) return fail(res, 400, parsed.error);
    const content = parsed.value;
    const asDraft = body(req).draft === true;
    if (!asDraft) {
      const problem = completeProblem(content);
      if (problem) return fail(res, 400, problem);
    }
    const documents = asDraft ? [] : idsOf(body(req).documents, MAX_DOCUMENTS);
    if (!documents) return fail(res, 400, "invalid_documents");

    const result = await db
      .tx(async (t) => {
        await adviserFunds(t, req, res, content.fundIds);
        await t.run(
          `INSERT INTO requests (fund_id, author_id, type, subject, urgency, desired_on, form, draft_message, status)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'draft')`,
          [
            content.fundIds[0],
            user.id,
            REQUEST_TYPE,
            content.subject,
            content.urgency,
            content.desiredOn,
            JSON.stringify(content.form),
            content.message,
          ],
        );
        const [row] = await t.rows<{ id: number }>("SELECT LAST_INSERT_ID() AS id");
        const requestId = Number(row!.id);
        await setFunds(t, requestId, content.fundIds);
        if (asDraft) {
          await trace(t, req, res, "request.draft_saved", { fundId: content.fundIds[0]!, requestId }, { subject: content.subject, funds: content.fundIds });
          return { id: requestId, reference: null as string | null };
        }
        return { id: requestId, reference: await send(t, req, res, requestId, content, documents) };
      })
      .catch(undoRefused);
    if (result instanceof Refused) return refuse(req, res, result);
    if (!asDraft) announce(result.id);
    res.status(201).json(result);
  });

  // --- Read: the request, its thread (internal notes for the manager side only), its history,
  // and what the reader may do
  router.get("/:id", async (req, res) => {
    if (!db) return unavailable(res);
    const user = me(res);
    const id = idOf(req.params.id);
    const row = id ? await load(db, req, res, id) : null;
    if (!row) return fail(res, 404, "not_found");
    const seesNotes = row.side === "manager" || seesEverything(user);

    const [messages, events, documents, versions, funds, closures] = await Promise.all([
      db.rows<Row>(
        // The side recorded with each message: what the author wrote as, whatever their access now
        `SELECT m.id, m.body, m.created_at, m.side, m.internal, u.id AS author_id, u.name AS author_name, u.email AS author_email
           FROM messages m JOIN users u ON u.id = m.author_id
          WHERE m.request_id = ? ${seesNotes ? "" : "AND NOT m.internal"} ORDER BY m.id`,
        [id],
      ),
      db.rows<Row>(
        `SELECT e.id, e.type, e.detail, e.created_at, u.id AS author_id, u.name AS author_name, u.email AS author_email
           FROM events e LEFT JOIN users u ON u.id = e.author_id
          WHERE e.request_id = ? AND e.type IN ('request.taken', 'request.status_changed', 'request.close_proposed', 'request.close_contested',
                                                'request.closed', 'request.reminder', 'request.reopened')
          ORDER BY e.id`,
        [id],
      ),
      db.rows<Row>("SELECT id, message_id, name, content_type, size FROM documents WHERE request_id = ? ORDER BY id", [id]),
      db.rows<Row>(
        `SELECT v.version, v.form, v.side, v.reason, v.created_at, u.id AS author_id, u.name AS author_name, u.email AS author_email
           FROM request_versions v JOIN users u ON u.id = v.author_id
          WHERE v.request_id = ? ORDER BY v.version`,
        [id],
      ),
      fundsOf(db, [row]),
      db.rows<Row>("SELECT id, conclusion, contest_reason, reopen_reason FROM request_closures WHERE request_id = ?", [id]),
    ]);
    // The words people wrote at each step of a closure live in request_closures, never in the
    // events: each step of the history gets its text back as detail.reason, as the page reads it
    const closureOf = new Map(closures.map((c) => [Number(c.id), c]));
    const withText = (type: string, detail: Record<string, unknown> | null) => {
      const column = CLOSURE_TEXT[type];
      const closure = column && detail?.closureId != null ? closureOf.get(Number(detail.closureId)) : undefined;
      return closure && column ? { ...detail, reason: closure[column] ?? null } : detail;
    };

    if (row.status !== "draft") {
      // Compliance: who read which request
      await audit(db, { action: "request.viewed", actor: actorOf(res), ip: ipOf(req), object: { type: "request", id: id! }, fundId: Number(row.fund_id) });
      // Seen: its notifications are read, and the person's bells (every tab) go down
      if (await markRequestRead(db, user.id, id!)) hub?.sendTo(new Set([user.id]), "notification", {});
    }

    res.json({
      ...summary(row, funds.get(id!) ?? []),
      form: json(row.form),
      draftMessage: row.status === "draft" ? (row.draft_message ?? "") : null,
      outcomeReason: row.outcome_reason ?? null,
      closedAt: iso(row.closed_at),
      messages: messages.map((m) => ({
        id: Number(m.id),
        body: m.body,
        createdAt: iso(m.created_at),
        author: person(m.author_id, m.author_name, m.author_email),
        side: m.side ?? null,
        internal: Boolean(m.internal),
        documents: documents
          .filter((d) => Number(d.message_id) === Number(m.id))
          .map((d) => ({ id: Number(d.id), name: d.name, contentType: d.content_type, size: Number(d.size) })),
      })),
      versions: versions.map((v) => ({
        version: Number(v.version),
        form: json(v.form),
        side: v.side,
        reason: v.reason ?? null,
        createdAt: iso(v.created_at),
        author: person(v.author_id, v.author_name, v.author_email),
      })),
      history: events.map((e) => ({
        id: Number(e.id),
        type: e.type,
        detail: withText(String(e.type), json(e.detail)),
        createdAt: iso(e.created_at),
        author: person(e.author_id, e.author_name, e.author_email),
      })),
      actions: actionsFor(row, user),
    });
  });

  // A change on a request: loads and locks it, checks the action is allowed, runs `work`.
  // Answers 404 (cannot see it), 409 (not allowed in its current state), 400 or 403 (refused by
  // `work`) or 204. Drafts are private: changing one tells nobody.
  async function change(
    req: Request,
    res: Response,
    allowed: (actions: Actions, row: Row) => boolean,
    work: (t: Db, row: Row, ref: Ref) => Promise<void>,
    options: { announce: boolean } = { announce: true },
  ) {
    if (!db) return unavailable(res);
    const user = me(res);
    const id = idOf(req.params.id);
    if (id === null) return fail(res, 404, "not_found");
    const result = await db
      .tx(async (t) => {
        const row = await load(t, req, res, id, true);
        if (!row) return "not_found";
        if (!allowed(actionsFor(row, user), row)) return "not_allowed";
        await work(t, row, { fundId: Number(row.fund_id), requestId: id });
        return "done";
      })
      .catch(undoRefused);
    if (result instanceof Refused) return refuse(req, res, result);
    if (result === "not_found") return fail(res, 404, "not_found");
    if (result === "not_allowed") return fail(res, 409, "not_allowed");
    if (options.announce) announce(id);
    res.status(204).end();
  }

  // --- Drafts: change, send, delete (their author, still adviser and contributor on the range)

  router.post("/:id/draft", (req, res) =>
    change(
      req,
      res,
      (a) => a.edit,
      async (t, _row, ref) => {
        const parsed = readContent(body(req));
        if (!parsed.ok) throw new Refused(parsed.error);
        const c = parsed.value;
        await adviserFunds(t, req, res, c.fundIds); // its funds may change, within one range
        await t.run(
          `UPDATE requests SET subject = ?, urgency = ?, desired_on = ?, form = ?, draft_message = ?, updated_at = UTC_TIMESTAMP()
            WHERE id = ?`,
          [c.subject, c.urgency, c.desiredOn, JSON.stringify(c.form), c.message, ref.requestId],
        );
        await setFunds(t, ref.requestId, c.fundIds);
        await trace(t, req, res, "request.draft_saved", { ...ref, fundId: c.fundIds[0]! }, { subject: c.subject, funds: c.fundIds });
      },
      { announce: false },
    ),
  );

  router.post("/:id/submit", (req, res) => {
    const documents = idsOf(body(req).documents, MAX_DOCUMENTS);
    if (!documents) return fail(res, 400, "invalid_documents");
    return change(
      req,
      res,
      (a) => a.edit,
      async (t, row, ref) => {
        const fundIds = await fundIdsOf(t, ref.requestId);
        const first = Number(row.fund_id);
        const content = contentOf(row, [first, ...fundIds.filter((f) => f !== first)]);
        const problem = completeProblem(content);
        if (problem) throw new Refused(problem);
        await adviserFunds(t, req, res, content.fundIds); // still the adviser of those funds
        await send(t, req, res, ref.requestId, content, documents);
      },
    );
  });

  router.post("/:id/delete", (req, res) =>
    change(
      req,
      res,
      (a) => a.edit,
      async (t, row, ref) => {
        await t.run("DELETE FROM request_funds WHERE request_id = ?", [ref.requestId]);
        await t.run("DELETE FROM requests WHERE id = ? AND status = 'draft'", [ref.requestId]);
        await trace(t, req, res, "request.draft_deleted", ref, { subject: row.subject });
      },
      { announce: false },
    ),
  );

  // --- Amend: either side changes the content of a sent conseil, with a reason. A new version;
  // the previous ones stay in the thread. Nobody has to accept it. Like a message, it moves the
  // status (statusAfterMessage).
  router.post("/:id/amend", (req, res) => {
    const parsed = readAmendment(req.body);
    if (!parsed.ok) return fail(res, 400, parsed.error);
    const { form, reason } = parsed.value;
    return change(
      req,
      res,
      (a) => a.amend,
      async (t, row, ref) => {
        const user = me(res);
        const [last] = await t.rows<{ version: number }>("SELECT COALESCE(MAX(version), 0) AS version FROM request_versions WHERE request_id = ?", [ref.requestId]);
        const version = Number(last?.version ?? 0) + 1;
        await t.run("INSERT INTO request_versions (request_id, version, form, author_id, side, reason) VALUES (?, ?, ?, ?, ?, ?)", [
          ref.requestId,
          version,
          JSON.stringify(form),
          user.id,
          row.side,
          reason,
        ]);
        await t.run("UPDATE requests SET form = ?, updated_at = UTC_TIMESTAMP() WHERE id = ?", [JSON.stringify(form), ref.requestId]);
        await event(t, "request.amended", ref, user.id, { version });
        await followThread(t, row, ref, user.id);
        await trace(t, req, res, "request.amended", ref, { version, reason, before: json(row.form), after: form });
      },
    );
  });

  // --- Thread

  // Reply (both sides). Moves the status: see statusAfterMessage.
  router.post("/:id/messages", async (req, res) => {
    const text = cleanText(body(req).body, LIMITS.message);
    if (!text) return fail(res, 400, "invalid_message");
    const documents = idsOf(body(req).documents, MAX_DOCUMENTS);
    if (!documents) return fail(res, 400, "invalid_documents");
    const user = me(res);
    await change(
      req,
      res,
      (a) => a.reply,
      async (t, row, ref) => {
        await t.run("INSERT INTO messages (request_id, author_id, side, body) VALUES (?, ?, ?, ?)", [ref.requestId, user.id, row.side, text]);
        if (documents.length) {
          const [message] = await t.rows<{ id: number }>("SELECT LAST_INSERT_ID() AS id");
          await attachDocuments(t, documents, { fundIds: await fundIdsOf(t, ref.requestId), requestId: ref.requestId, messageId: Number(message!.id), userId: user.id });
        }
        await event(t, "request.message_added", ref, user.id);
        await followThread(t, row, ref, user.id);
        await trace(t, req, res, "request.message_added", ref, documents.length ? { documents } : undefined);
      },
    );
  });

  // Internal note: the manager side only, never shown to advisers; no attachment (a document
  // belongs to its fund, every member could download it). Turned off for now: allowedActions never
  // allows it, so this answers 409; the notes written before still show to the manager side.
  router.post("/:id/notes", async (req, res) => {
    const text = cleanText(body(req).body, LIMITS.message);
    if (!text) return fail(res, 400, "invalid_message");
    const user = me(res);
    await change(
      req,
      res,
      (a) => a.note,
      async (t, _row, ref) => {
        await t.run("INSERT INTO messages (request_id, author_id, side, internal, body) VALUES (?, ?, 'manager', TRUE, ?)", [ref.requestId, user.id, text]);
        await t.run("UPDATE requests SET updated_at = UTC_TIMESTAMP() WHERE id = ?", [ref.requestId]);
        await event(t, "request.note_added", ref, user.id);
        await trace(t, req, res, "request.note_added", ref);
      },
    );
  });

  // --- Manager side

  // Take the request: it is theirs, in analysis
  router.post("/:id/take", (req, res) =>
    change(
      req,
      res,
      (a) => a.take,
      async (t, row, ref) => {
        const user = me(res);
        await t.run("UPDATE requests SET assigned_to = ?, status = 'in_progress', updated_at = UTC_TIMESTAMP() WHERE id = ?", [user.id, ref.requestId]);
        await event(t, "request.taken", ref, user.id, { from: row.status, to: "in_progress" }); // taken = in analysis: one event
        await trace(t, req, res, "request.taken", ref, { previousAssignee: row.assigned_to ?? null });
      },
    ),
  );

  // Move it to "in analysis" or "waiting for the adviser" by hand. Turned off: the thread moves the
  // status (allowedActions gives no status to choose, so this answers 409).
  router.post("/:id/status", (req, res) => {
    const status = field(req.body, "status") as Status;
    return change(
      req,
      res,
      (a) => a.setStatus.includes(status),
      async (t, row, ref) => {
        const user = me(res);
        await t.run("UPDATE requests SET status = ?, updated_at = UTC_TIMESTAMP() WHERE id = ?", [status, ref.requestId]);
        await event(t, "request.status_changed", ref, user.id, { from: row.status, to: status });
        await trace(t, req, res, "request.status_changed", ref, { before: row.status, after: status });
      },
    );
  });

  // The version in force: what a closure refers to, what is actually executed
  async function lastVersion(t: Db, requestId: number): Promise<number | null> {
    const [last] = await t.rows<{ version: number | null }>("SELECT MAX(version) AS version FROM request_versions WHERE request_id = ?", [requestId]);
    return last?.version == null ? null : Number(last.version);
  }

  // A closure is a row of request_closures (migration 061): the proposal, its decision, its
  // reopening, with the texts people wrote. The events point to it (closureId), never carry a text.
  type Closure = { id: number; proposedBy: number };

  // The closure the conseil is at: the one waiting for the adviser side (closing), or the validated
  // one not reopened (closed). One made by the previous version during a deployment has no row yet:
  // recorded now, from what the conseil holds.
  async function currentClosure(t: Db, row: Row, ref: Ref, userId: number): Promise<Closure> {
    const waiting = row.status === "closing";
    const [found] = await t.rows<{ id: number; proposed_by: number }>(
      `SELECT id, proposed_by FROM request_closures
        WHERE request_id = ? AND ${waiting ? "decision IS NULL" : "decision = 'validated' AND reopened_at IS NULL"}
        ORDER BY id DESC LIMIT 1 FOR UPDATE`,
      [ref.requestId],
    );
    if (found) return { id: Number(found.id), proposedBy: Number(found.proposed_by) };
    const [last] = await t.rows<{ author_id: number | null }>(
      "SELECT author_id FROM events WHERE request_id = ? AND type IN ('request.close_proposed', 'request.closed') ORDER BY id DESC LIMIT 1",
      [ref.requestId],
    );
    const proposedBy = Number(last?.author_id ?? row.assigned_to ?? userId);
    const version = await lastVersion(t, ref.requestId);
    const id = await addClosure(t, ref.requestId, version, row.outcome as Outcome, String(row.outcome_reason ?? ""), proposedBy);
    if (!waiting) {
      await t.run("UPDATE request_closures SET decision = 'validated', decided_by = ?, decided_at = ? WHERE id = ?", [proposedBy, row.closed_at, id]);
    }
    return { id, proposedBy };
  }

  async function addClosure(t: Db, requestId: number, version: number | null, outcome: Outcome, conclusion: string, proposedBy: number): Promise<number> {
    await t.run("INSERT INTO request_closures (request_id, version, outcome, conclusion, proposed_by) VALUES (?, ?, ?, ?, ?)", [
      requestId,
      version,
      outcome,
      conclusion,
      proposedBy,
    ]);
    const [added] = await t.rows<{ id: number }>("SELECT LAST_INSERT_ID() AS id");
    return Number(added!.id);
  }

  // Close with an outcome (CLOSE_OUTCOMES) and a conclusion (« Bilan / conclusion »): they document
  // the decision, one for the whole conseil whatever its number of funds. The manager side proposes
  // it; the conseil waits for the adviser side to validate it (closing): closed_at is set then.
  router.post("/:id/close", (req, res) => {
    const outcome = field(req.body, "outcome") as Outcome;
    if (!OUTCOMES.includes(outcome)) return fail(res, 400, "invalid_outcome");
    const reason = cleanText(body(req).reason, LIMITS.reason);
    if (!reason) return fail(res, 400, "invalid_conclusion");
    return change(
      req,
      res,
      (a) => a.close.includes(outcome),
      async (t, row, ref) => {
        const user = me(res);
        await t.run(
          `UPDATE requests SET status = 'closing', outcome = ?, outcome_reason = ?,
                  updated_at = UTC_TIMESTAMP(), assigned_to = COALESCE(assigned_to, ?)
            WHERE id = ?`,
          [outcome, reason, user.id, ref.requestId],
        );
        const version = await lastVersion(t, ref.requestId);
        const closureId = await addClosure(t, ref.requestId, version, outcome, reason, user.id);
        await event(t, "request.close_proposed", ref, user.id, { from: row.status, outcome, version, closureId });
        await trace(t, req, res, "request.close_proposed", ref, { outcome, reason, version, closureId });
      },
    );
  });

  // --- Adviser side: the closure proposed

  // Validate it: the conseil is closed, with the outcome and conclusion proposed. request.closed
  // keeps its meaning (the final closure) for whoever reads the events.
  router.post("/:id/close/validate", (req, res) =>
    change(
      req,
      res,
      (a) => a.validateClose,
      async (t, row, ref) => {
        const user = me(res);
        const closure = await currentClosure(t, row, ref, user.id);
        await t.run("UPDATE request_closures SET decision = 'validated', decided_by = ?, decided_at = UTC_TIMESTAMP() WHERE id = ?", [user.id, closure.id]);
        await t.run("UPDATE requests SET status = 'closed', closed_at = UTC_TIMESTAMP(), updated_at = UTC_TIMESTAMP() WHERE id = ?", [ref.requestId]);
        const version = await lastVersion(t, ref.requestId);
        const proposedBy = closure.proposedBy;
        await event(t, "request.closed", ref, user.id, { from: row.status, outcome: row.outcome, version, proposedBy, closureId: closure.id });
        await trace(t, req, res, "request.closed", ref, { outcome: row.outcome, reason: row.outcome_reason, version, proposedBy, closureId: closure.id });
      },
    ),
  );

  // Contest it, with a reason: back in analysis, with the manager side; the outcome proposed stays
  // in its closure (request_closures), in the history and in the audit trail
  router.post("/:id/close/contest", (req, res) => {
    const reason = cleanText(body(req).reason, LIMITS.reason);
    if (!reason) return fail(res, 400, "invalid_reason");
    return change(
      req,
      res,
      (a) => a.contestClose,
      async (t, row, ref) => {
        const user = me(res);
        const closure = await currentClosure(t, row, ref, user.id);
        await t.run(
          "UPDATE request_closures SET decision = 'contested', decided_by = ?, decided_at = UTC_TIMESTAMP(), contest_reason = ? WHERE id = ?",
          [user.id, reason, closure.id],
        );
        await t.run(
          "UPDATE requests SET status = 'in_progress', outcome = NULL, outcome_reason = NULL, updated_at = UTC_TIMESTAMP() WHERE id = ?",
          [ref.requestId],
        );
        await event(t, "request.close_contested", ref, user.id, { outcome: row.outcome, closureId: closure.id });
        await trace(t, req, res, "request.close_contested", ref, { reason, outcome: row.outcome, conclusion: row.outcome_reason, closureId: closure.id });
      },
    );
  });

  // An administrator reopens a closed request (a closure made by mistake), with a reason. The
  // previous outcome stays in the history and the audit trail.
  router.post("/:id/reopen", (req, res) => {
    const reason = cleanText(body(req).reason, LIMITS.reason);
    if (!reason) return fail(res, 400, "invalid_reason");
    return change(
      req,
      res,
      (a) => a.reopen,
      async (t, row, ref) => {
        const user = me(res);
        const closure = await currentClosure(t, row, ref, user.id);
        await t.run("UPDATE request_closures SET reopened_by = ?, reopened_at = UTC_TIMESTAMP(), reopen_reason = ? WHERE id = ?", [
          user.id,
          reason,
          closure.id,
        ]);
        await t.run(
          `UPDATE requests SET status = 'in_progress', outcome = NULL, outcome_reason = NULL, closed_at = NULL, updated_at = UTC_TIMESTAMP()
            WHERE id = ?`,
          [ref.requestId],
        );
        await event(t, "request.reopened", ref, user.id, { previousOutcome: row.outcome, closureId: closure.id });
        await trace(t, req, res, "request.reopened", ref, { reason, previousOutcome: row.outcome, previousReason: row.outcome_reason, closureId: closure.id });
      },
    );
  });

  return router;
}
