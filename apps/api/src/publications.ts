// Publications: what one contains, who may do what with it, what becomes of its e-mail. Pure
// functions, tested on their own; the routes (routes/publications.ts) and the e-mail task
// (newsletter.ts) only read the database and apply them.
//
// A publication is information the managers allowed to publish (users.can_publish, ticked by an
// administrator) send one way to the advisers they target: no reaction, no comment. Once published
// it never changes: a correction is a new publication pointing to it. Its author or an
// administrator can withdraw it: it then disappears for its readers.
//
// Written like a post on a social network: a title, a text (the `summary` column, the name it had
// when it was the summary of an HTML content), photos and documents. The HTML content of the older
// ones is still shown (in a sandboxed frame), and still accepted, but the form no longer offers it.
import { cleanText } from "./requests.ts";

export const CATEGORIES = [
  "investment_letter",
  "market_summary",
  "management_comment",
  "convictions",
  "regulatory",
  "fund_news",
  "note",
] as const;
export type Category = (typeof CATEGORIES)[number];

// For the e-mail; the pages have their own labels
export const CATEGORY_LABEL: Record<Category, string> = {
  investment_letter: "Lettre d'investissement",
  market_summary: "Résumé marchés",
  management_comment: "Commentaire de gestion",
  convictions: "Convictions / éclairages",
  regulatory: "Information réglementaire",
  fund_news: "Actualité fonds",
  note: "Note ponctuelle",
};

// all: everyone with a current access to a fund; organisation: its accounts; funds: their members
export const TARGETS = ["all", "organisation", "funds"] as const;
export type TargetKind = (typeof TARGETS)[number];

export const STATUSES = ["draft", "published", "withdrawn"] as const;
export type Status = (typeof STATUSES)[number];

export const LIMITS = { title: 200, summary: 10_000, html: 500_000, reason: 2_000, funds: 50, documents: 10 };

// The photos of a publication: its images, shown in it; its other documents are listed below it
export const PHOTO_TYPES = ["image/jpeg", "image/png"];

// The start of a text for an e-mail: whole words, at most `max` characters, « … » when cut
export function excerpt(text: string, max = 600): string {
  if (text.length <= max) return text;
  const cut = text.slice(0, max);
  const space = cut.search(/\s\S*$/);
  return `${(space > max / 2 ? cut.slice(0, space) : cut).trimEnd()} …`;
}

type Parsed<T> = { ok: true; value: T } | { ok: false; error: string };

export type Target = { target: TargetKind; organisationId: number | null; fundIds: number[] };

export type Draft = Target & {
  category: Category;
  title: string;
  summary: string;
  html: string | null;
  sendEmail: boolean;
  documents: number[];
};

const positiveId = (raw: unknown): number | null => {
  if (typeof raw === "number" && Number.isSafeInteger(raw) && raw > 0) return raw;
  return typeof raw === "string" && /^[1-9]\d{0,15}$/.test(raw) ? Number(raw) : null;
};

// Distinct ids, at most `max`: [] when absent, null when malformed
const idList = (raw: unknown, max: number): number[] | null => {
  if (raw === undefined || raw === null) return [];
  if (!Array.isArray(raw) || raw.length > max) return null;
  const ids = raw.map(positiveId);
  if (ids.some((id) => id === null)) return null;
  return [...new Set(ids as number[])];
};

// Who a publication is for. Fund ids may come as an array (JSON body) or "1,2,3" (query string).
export function parseTarget(raw: { target?: unknown; organisationId?: unknown; fundIds?: unknown }): Parsed<Target> {
  const target = raw.target as TargetKind;
  if (!TARGETS.includes(target)) return { ok: false, error: "invalid_target" };
  if (target === "all") return { ok: true, value: { target, organisationId: null, fundIds: [] } };
  if (target === "organisation") {
    const organisationId = positiveId(raw.organisationId);
    if (organisationId === null) return { ok: false, error: "invalid_target" };
    return { ok: true, value: { target, organisationId, fundIds: [] } };
  }
  const list = typeof raw.fundIds === "string" ? (raw.fundIds === "" ? [] : raw.fundIds.split(",")) : raw.fundIds;
  const fundIds = idList(list, LIMITS.funds);
  if (!fundIds || fundIds.length === 0) return { ok: false, error: "invalid_target" };
  return { ok: true, value: { target, organisationId: null, fundIds } };
}

// The HTML content: optional, kept as written (it is only ever shown in a sandboxed frame), without
// the NUL characters MySQL text cannot hold. Empty: none. undefined: too long or not text.
export function cleanHtml(raw: unknown): string | null | undefined {
  if (raw === undefined || raw === null) return null;
  if (typeof raw !== "string") return undefined;
  const html = raw.replace(/\u0000/g, "").trim();
  if (html.length === 0) return null;
  return html.length <= LIMITS.html ? html : undefined;
}

// A draft as the form sends it
export function parseDraft(body: unknown): Parsed<Draft> {
  const b = (body ?? {}) as Record<string, unknown>;
  const category = b.category as Category;
  if (!CATEGORIES.includes(category)) return { ok: false, error: "invalid_category" };
  const title = cleanText(b.title, LIMITS.title);
  if (!title) return { ok: false, error: "invalid_title" };
  const summary = cleanText(b.summary, LIMITS.summary);
  if (!summary) return { ok: false, error: "invalid_summary" };
  const html = cleanHtml(b.html);
  if (html === undefined) return { ok: false, error: "invalid_html" };
  const target = parseTarget(b);
  if (!target.ok) return target;
  if (b.sendEmail !== undefined && typeof b.sendEmail !== "boolean") return { ok: false, error: "invalid_send_email" };
  const documents = idList(b.documents, LIMITS.documents);
  if (!documents) return { ok: false, error: "invalid_documents" };
  return {
    ok: true,
    value: { ...target.value, category, title, summary, html, sendEmail: b.sendEmail !== false, documents },
  };
}

// --- Who may do what

export type PublicationState = { status: Status; authorId: number };
export type Publisher = { id: number; isAdmin: boolean; isAuditor: boolean; canPublish: boolean };

export type Actions = {
  edit: boolean; // change the draft
  delete: boolean; // delete the draft
  publish: boolean;
  withdraw: boolean;
  correct: boolean; // write a correction
};

export function allowedActions(publication: PublicationState, user: Publisher): Actions {
  if (user.isAuditor) return { edit: false, delete: false, publish: false, withdraw: false, correct: false };
  const own = publication.authorId === user.id;
  const ownDraft = publication.status === "draft" && own && user.canPublish;
  const published = publication.status === "published";
  return {
    edit: ownDraft,
    delete: ownDraft,
    publish: ownDraft,
    withdraw: published && (own || user.isAdmin),
    // Only its author corrects it (an administrator withdraws it); the target is checked again
    // for them, like any publication (routes/publications.ts)
    correct: published && own && user.canPublish,
  };
}

// Whether someone tracks their readings (first reading, "unread" marks): not the author, not the
// administrators and auditors who see everything
export const tracksReading = (user: { id: number; isAdmin: boolean; isAuditor: boolean }, authorId: number): boolean =>
  !user.isAdmin && !user.isAuditor && user.id !== authorId;

// --- The e-mail of a recipient, when the task handles it

export type EmailDecision = "send" | "opted_out" | "skipped";

export function emailDecision(r: { published: boolean; reachable: boolean; optedOut: boolean; canSend: boolean }): EmailDecision {
  if (!r.published || !r.reachable) return "skipped"; // withdrawn meanwhile, account or organisation deactivated
  if (r.optedOut) return "opted_out";
  return r.canSend ? "send" : "skipped"; // sending not set up: nothing kept to send later
}
