// Conseils (requests): what one contains, who may do what on it. Pure functions, tested on their
// own; the routes (routes/requests.ts) only read the database and apply them.
//
//   draft ──send──► new (Envoyé) ──take──► in_progress (En analyse)
//   (its author only)   │                      ▲      │
//                       │                      │      │ the manager side replies or changes it
//                       └── the manager side replies or changes it ──► waiting_adviser (Attente conseiller)
//                                              └────── the adviser side replies or changes it
//   then the manager side closes it: followed, partly_followed, not_followed or abandoned, + a
//   conclusion (« Bilan / conclusion »). The closure waits for the adviser side (closing, « Clôture
//   à valider »): an adviser validates it (closed), or contests it with a reason (back to
//   in_progress, the outcome cleared). An administrator may reopen a closed one, with a reason.
// The status follows the thread: nobody moves it by hand. Until the closure is proposed, either
// side may change a conseil's content (amend): each change is a new version, with its reason;
// nobody has to accept it, the closure refers to the last one.
// A conseil is about one or more funds of the same range (« gamme »): one conversation for all.
// There is one kind of conseil: a subject, an optional message, optional lines. The « questions »
// written before are conseils like the others (requests.type keeps what they were).
import type { Side } from "./access.ts";

// What new conseils store in requests.type (NOT NULL); « question » in the older ones
export const REQUEST_TYPE = "investment_advice";

export const STATUSES = ["draft", "new", "in_progress", "waiting_adviser", "closing", "closed"] as const;
export type Status = (typeof STATUSES)[number];

// followed = accepté, partly_followed = aménagé, not_followed = refusé; answered (répondu): the
// outcome of the former questions, shown on those, no longer given
export const OUTCOMES = ["followed", "partly_followed", "not_followed", "abandoned", "answered"] as const;
export type Outcome = (typeof OUTCOMES)[number];
export const CLOSE_OUTCOMES: Outcome[] = ["followed", "partly_followed", "not_followed", "abandoned"];

export const LINE_SIDES = ["buy", "sell"] as const;
export const URGENCIES = ["normal", "high"] as const;
export type Urgency = (typeof URGENCIES)[number];

export const LIMITS = { subject: 200, message: 10_000, reason: 5_000, instrument: 200, amount: 100, lines: 30, funds: 50 };

// --- Text

// Invisible control characters are dropped (line breaks and tabs kept, Windows line breaks
// made plain); emoji and any other Unicode character are kept, the tables are in utf8mb4.
// Returns null when the text is empty or too long once cleaned.
export function cleanText(raw: unknown, max: number): string | null {
  if (typeof raw !== "string") return null;
  const text = raw
    .replace(/\r\n?/g, "\n")
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, "")
    .trim();
  return text.length > 0 && text.length <= max ? text : null;
}

// --- ISIN: 2 letters (country), 9 letters or digits, 1 check digit (Luhn on the letters
// turned into numbers, A = 10 … Z = 35)
export function isValidIsin(raw: string): boolean {
  const isin = raw.toUpperCase();
  if (!/^[A-Z]{2}[A-Z0-9]{9}[0-9]$/.test(isin)) return false;
  const digits = [...isin].map((c) => (/[A-Z]/.test(c) ? String(c.charCodeAt(0) - 55) : c)).join("");
  let sum = 0;
  for (let i = 0; i < digits.length; i++) {
    let d = Number(digits[digits.length - 1 - i]);
    if (i % 2 === 1) {
      d *= 2;
      if (d > 9) d -= 9;
    }
    sum += d;
  }
  return sum % 10 === 0;
}

// --- Lines: what the conseil is about, as free as the adviser wants. Optional: a conseil may be its
// subject and its message only.
// instrument: anything that names it, an ISIN, a ticker, a name, or a theme (« renforcer la tech »);
// side: buy or sell, or neither; amount: as typed (« 2 % », « 500 k€ », « la moitié »).
// The conseils sent before kept their own shape (a nature, an ISIN, a unit, a rationale): stored as
// they were, shown as they were.

export type Line = { instrument: string; side: (typeof LINE_SIDES)[number] | ""; amount: string };

// The lines typed in a form, cleaned (empty rows dropped), with the first problem found if any
export function cleanLines(raw: unknown): { lines: Line[]; problem: string | null } {
  const lines: Line[] = [];
  let problem: string | null = null;
  const flag = (code: string) => {
    problem ??= code;
  };
  if (raw === undefined || raw === null) return { lines, problem };
  if (!Array.isArray(raw)) return { lines, problem: "invalid_lines" };
  if (raw.length > LIMITS.lines) flag("too_many_lines");
  for (const item of raw.slice(0, LIMITS.lines)) {
    const r = (item ?? {}) as Record<string, unknown>;
    // One line of text: control characters dropped, spaces and line breaks made single spaces
    const text = (k: string, max: number) =>
      typeof r[k] === "string" ? (r[k] as string).replace(/[\u0000-\u001F\u007F]/g, " ").replace(/\s+/g, " ").trim().slice(0, max) : "";
    const line: Line = {
      instrument: text("instrument", LIMITS.instrument),
      side: (LINE_SIDES as readonly unknown[]).includes(r.side) ? (r.side as Line["side"]) : "",
      amount: text("amount", LIMITS.amount),
    };
    if (!line.instrument && !line.amount) continue; // an empty row of the form (a side alone says nothing)
    if (!line.instrument) flag("line_instrument_required");
    lines.push(line);
  }
  return { lines, problem };
}

// --- The content of a request: kept as a draft (possibly incomplete), checked in full when sent

export type Advice = { lines: Line[] };

export type Content = {
  fundIds: number[]; // one or more, of the same range (checked by the route); the first one first
  subject: string;
  message: string;
  urgency: Urgency;
  desiredOn: string | null; // YYYY-MM-DD, a wish of the adviser
  form: Advice;
};

type Parsed<T> = { ok: true; value: T } | { ok: false; error: string };

const positiveId = (raw: unknown): number | null => (typeof raw === "number" && Number.isSafeInteger(raw) && raw > 0 ? raw : null);
const DAY = /^\d{4}-\d{2}-\d{2}$/;
const realDay = (raw: unknown): string | null => {
  if (typeof raw !== "string" || !DAY.test(raw)) return null;
  const d = new Date(`${raw}T12:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === raw ? raw : null;
};
const blank = (raw: unknown) => raw === undefined || raw === null || (typeof raw === "string" && raw.trim() === "");

// The funds chosen: one or more ids, each once, in the order given. fundId alone (one fund) is
// read too.
export function readFundIds(b: Record<string, unknown>): number[] | null {
  const raw = b.fundIds === undefined && b.fundId !== undefined ? [b.fundId] : b.fundIds;
  if (!Array.isArray(raw) || raw.length === 0 || raw.length > LIMITS.funds) return null;
  const ids = raw.map(positiveId);
  if (ids.some((id) => id === null)) return null;
  return [...new Set(ids as number[])];
}

// The content as typed: what is there must be well-formed; whether it is complete is checked when
// it is sent (completeProblem). A draft is saved as long as this succeeds.
export function readContent(body: unknown): Parsed<Content> {
  const b = (body ?? {}) as Record<string, unknown>;
  const fundIds = readFundIds(b);
  if (fundIds === null) return { ok: false, error: "invalid_fund" };
  const subject = blank(b.subject) ? "" : cleanText(b.subject, LIMITS.subject);
  if (subject === null) return { ok: false, error: "invalid_subject" };
  const message = blank(b.message) ? "" : cleanText(b.message, LIMITS.message);
  if (message === null) return { ok: false, error: "invalid_message" };
  const urgency = (b.urgency ?? "normal") as Urgency;
  if (!URGENCIES.includes(urgency)) return { ok: false, error: "invalid_urgency" };
  const desiredOn = blank(b.desiredOn) ? null : realDay(b.desiredOn);
  if (!blank(b.desiredOn) && !desiredOn) return { ok: false, error: "invalid_desired_date" };
  const form = readAdviceForm(b.form);
  if (!form.ok) return form;
  return { ok: true, value: { fundIds, subject, message, urgency, desiredOn, form: form.value } };
}

// The advice part of a form (its lines), well-formed; no line at all is fine
function readAdviceForm(raw: unknown): Parsed<Advice> {
  const f = (raw ?? {}) as Record<string, unknown>;
  const { lines, problem } = cleanLines(f.lines);
  if (problem) return { ok: false, error: problem };
  return { ok: true, value: { lines } };
}

// A change of a sent conseil: its new lines, and the reason for the change
export function readAmendment(body: unknown): Parsed<{ form: Advice; reason: string }> {
  const b = (body ?? {}) as Record<string, unknown>;
  const parsed = readAdviceForm(b.form);
  if (!parsed.ok) return parsed;
  const reason = cleanText(b.reason, LIMITS.reason);
  if (!reason) return { ok: false, error: "invalid_reason" };
  return { ok: true, value: { form: parsed.value, reason } };
}

// What is still missing to send it, or null: a subject (the message and the lines are optional)
export function completeProblem(c: Content): string | null {
  if (!c.subject) return "invalid_subject";
  return null;
}

// --- Who may do what. side: the user's acting side on the fund (null: no contributor access, or
// an administrator or auditor who is not a member, who can read but not act).

export type RequestState = { status: Status; authorId: number; assignedTo: number | null };

export type Actions = {
  edit: boolean; // the draft: change it, send it, delete it
  amend: boolean; // change the content of a sent conseil (a new version)
  reply: boolean;
  note: boolean; // internal note, manager side only: turned off for now (never true), the route stays
  take: boolean;
  setStatus: Status[]; // the statuses one could move it to by hand: none, the thread moves it
  close: Outcome[]; // the outcomes it may be closed with (a closure to validate); [] = cannot close
  validateClose: boolean; // the closure proposed by the manager side: accept it (adviser side)
  contestClose: boolean; // or contest it, with a reason (adviser side)
  reopen: boolean;
};

const NONE: Actions = {
  edit: false,
  amend: false,
  reply: false,
  note: false,
  take: false,
  setStatus: [],
  close: [],
  validateClose: false,
  contestClose: false,
  reopen: false,
};

export function allowedActions(request: RequestState, side: Side | null, userId: number, isAdmin = false): Actions {
  if (request.status === "draft") return { ...NONE, edit: request.authorId === userId && side === "adviser" };
  if (request.status === "closed") return { ...NONE, reopen: isAdmin };
  // A closure waits for the adviser side: nothing else happens until they validate or contest it
  if (request.status === "closing") return { ...NONE, validateClose: side === "adviser", contestClose: side === "adviser" };
  const manager = side === "manager";
  return {
    ...NONE,
    amend: side !== null,
    reply: side !== null,
    take: manager && request.assignedTo !== userId,
    close: manager ? CLOSE_OUTCOMES : [],
  };
}

// The status after a message or a change of the content: the manager side answering hands it to
// the adviser (waiting_adviser; a request nobody took is theirs from then on); the adviser side
// answering while the manager waits for them gives the hand back (in_progress). Otherwise unchanged.
export function statusAfterMessage(request: { status: Status; assignedTo: number | null }, side: Side): { status: Status; takenBy: "author" | null } {
  if (side === "manager" && (request.status === "new" || request.status === "in_progress")) {
    return { status: "waiting_adviser", takenBy: request.assignedTo === null ? "author" : null };
  }
  if (side === "adviser" && request.status === "waiting_adviser") return { status: "in_progress", takenBy: null };
  return { status: request.status, takenBy: null };
}

// CON-2026-00042
export const referenceOf = (year: number, n: number) => `CON-${year}-${String(n).padStart(5, "0")}`;
