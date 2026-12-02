// A conseil (request) as the API returns it, and how its codes read in French.
import type { PillTone } from "@/shared/ui";

// closing: the manager side closed it, the adviser side has to validate (or contest) the closure
export type RequestStatus = "draft" | "new" | "in_progress" | "waiting_adviser" | "closing" | "closed";
export type Outcome = "followed" | "partly_followed" | "not_followed" | "abandoned" | "answered";
export type AdviceKind = "buy" | "sell" | "switch" | "allocation" | "other";
export type LineSide = "buy" | "sell";
export type Unit = "EUR" | "PCT" | "UNITS";
export type Urgency = "normal" | "high";
// Same values as the fund entity's Side (entities do not import each other)
export type Side = "adviser" | "manager";

export type Person = { id: number; name: string; email: string };

export type FundRef = { id: number; name: string };

export type RequestSummary = {
  id: number;
  reference: string | null; // CON-2026-00042, given when it is sent; null for a draft
  funds: FundRef[]; // one or more, of the same range; the first one first
  range: FundRef | null; // the range (« gamme ») of its funds
  kind: AdviceKind | null; // the conseils sent before the free lines only
  subject: string;
  urgency: Urgency;
  desiredOn: string | null; // YYYY-MM-DD
  status: RequestStatus;
  outcome: Outcome | null;
  author: Person;
  assignee: Person | null;
  mySide: Side | null;
  myLevel: "reader" | "contributor" | null;
  createdAt: string;
  submittedAt: string | null;
  updatedAt: string;
  closedAt: string | null;
};

// A line: what it is about, in free text (an ISIN, a ticker, a name, a theme), a side or none, an
// amount as typed. The conseils sent before the free lines also have an ISIN, a unit, a nature
// (kind) and a rationale: shown as they were.
export type AdviceLine = { instrument: string; side: LineSide | ""; amount: string; isin?: string; unit?: Unit | "" };
export type Advice = { lines: AdviceLine[]; kind?: AdviceKind | ""; rationale?: string };
// Requests sent before the instrument lines: one ISIN, a direction, a quantity in words
export type LegacyAdvice = { isin: string; direction: "buy" | "sell" | "switch"; targetIsin: string | null; amount: string; rationale: string };

// documents: same shape as the document entity's Attachment (entities do not import each other)
export type Message = {
  id: number;
  body: string;
  createdAt: string;
  author: Person;
  side: Side | null;
  internal: boolean; // a note of the manager side, never shown to advisers
  documents: { id: number; name: string; contentType: string; size: number }[];
};
export type HistoryEntry = { id: number; type: string; detail: Record<string, string> | null; createdAt: string; author: Person | null };
export type RequestActions = {
  edit: boolean; // the draft, by its author
  amend: boolean; // change the content of a sent conseil (a new version)
  reply: boolean;
  note: boolean;
  take: boolean;
  setStatus: RequestStatus[];
  close: Outcome[]; // the manager side proposes the closure
  validateClose: boolean; // the adviser side validates it
  contestClose: boolean; // or contests it, with a reason
  reopen: boolean;
};

// One version of a conseil's content: 1 as sent, then one per change, with its reason
export type AdviceVersion = { version: number; form: Advice | LegacyAdvice; side: Side; reason: string | null; createdAt: string; author: Person };

export type RequestDetail = RequestSummary & {
  form: Advice | LegacyAdvice | null; // the version in force
  versions: AdviceVersion[];
  draftMessage: string | null; // the first message of a draft, its author only
  outcomeReason: string | null; // the conclusion (« Bilan / conclusion »), proposed or validated
  closedAt: string | null;
  messages: Message[];
  history: HistoryEntry[];
  actions: RequestActions;
};

export const isLegacyAdvice = (form: Advice | LegacyAdvice | null): form is LegacyAdvice => Boolean(form && "isin" in form);

// A request from before the instrument lines, as lines: what is sold, what is bought, the quantity
// as it was written (no unit of its own)
export function legacyLines(form: LegacyAdvice): AdviceLine[] {
  const line = (isin: string, side: AdviceLine["side"]): AdviceLine => ({ instrument: "", isin, side, amount: form.amount });
  if (form.direction === "switch") return [line(form.isin, "sell"), ...(form.targetIsin ? [line(form.targetIsin, "buy")] : [])];
  return [line(form.isin, form.direction)];
}

export const STATUS: Record<RequestStatus, { label: string; tone: PillTone }> = {
  draft: { label: "Brouillon", tone: "neutral" },
  new: { label: "Envoyé", tone: "info" },
  in_progress: { label: "En analyse", tone: "warning" },
  waiting_adviser: { label: "Attente conseiller", tone: "neutral" },
  closing: { label: "Clôture à valider", tone: "warning" },
  closed: { label: "Clôturé", tone: "success" },
};

// The conclusion written when closing (outcome_reason)
export const CONCLUSION_LABEL = "Bilan / conclusion";

export const OUTCOME_LABEL: Record<Outcome, string> = {
  followed: "Accepté",
  partly_followed: "Aménagé",
  not_followed: "Refusé",
  abandoned: "Abandonné",
  answered: "Répondu",
};

// The verdict as a pill: accepted in green, adapted in blue, refused in red
export const OUTCOME_TONE: Record<Outcome, PillTone> = {
  followed: "success",
  partly_followed: "info",
  not_followed: "error",
  abandoned: "neutral",
  answered: "success",
};

export const KIND_LABEL: Record<AdviceKind, string> = { buy: "Achat", sell: "Vente", switch: "Arbitrage", allocation: "Allocation", other: "Autre" };
export const SIDE_TEXT: Record<LineSide, string> = { buy: "Achat", sell: "Vente" };
export const UNIT_LABEL: Record<Unit, string> = { EUR: "€", PCT: "%", UNITS: "parts" };
export const URGENCY_LABEL: Record<Urgency, string> = { normal: "Normale", high: "Haute" };

// "+2 %", "500 k€"; a line written before the free lines: "250000 €", "2 %", "500 parts"
export const lineAmount = (l: Pick<AdviceLine, "amount" | "unit">) => (l.amount ? `${l.amount}${l.unit ? ` ${UNIT_LABEL[l.unit]}` : ""}` : "—");

// What a line is about: its text, or the ISIN of a line written before the free lines
export const lineLabel = (l: Pick<AdviceLine, "instrument" | "isin">) => l.instrument || l.isin || "";

// The funds of a conseil in a few words: "Fonds A", "Fonds A, Fonds B", "Gamme X · 4 fonds"
export function fundsLabel(r: Pick<RequestSummary, "funds" | "range">): string {
  if (r.funds.length <= 2) return r.funds.map((f) => f.name).join(", ");
  return `${r.range?.name ?? r.funds[0]!.name} · ${r.funds.length} fonds`;
}

export const personName = (p: Person | null | undefined) => (p ? p.name || p.email : "—");

// What changed from one version to the next, line by line: a line is the same instrument (its
// ISIN, else its name); "changed" keeps what it was before
export type LineChange =
  | { status: "same" | "added"; line: AdviceLine }
  | { status: "removed"; line: AdviceLine }
  | { status: "changed"; line: AdviceLine; before: AdviceLine };

const lineKey = (l: AdviceLine) => (l.isin || l.instrument).toUpperCase();
const sameUnit = (a: AdviceLine, b: AdviceLine) => (a.unit ?? "") === (b.unit ?? "");

export function diffLines(before: AdviceLine[], after: AdviceLine[]): LineChange[] {
  const previous = new Map(before.map((l) => [lineKey(l), l]));
  const changes: LineChange[] = after.map((line) => {
    const old = previous.get(lineKey(line));
    previous.delete(lineKey(line));
    if (!old) return { status: "added", line };
    const same = old.side === line.side && old.amount === line.amount && sameUnit(old, line);
    return same ? { status: "same", line } : { status: "changed", line, before: old };
  });
  return [...changes, ...[...previous.values()].map((line) => ({ status: "removed" as const, line }))];
}

// A conseil named in a sentence: its reference once sent
export const requestLabel = (r: Pick<RequestSummary, "reference" | "id">) => r.reference ?? `brouillon n° ${r.id}`;

// One line of the history, e.g. "Anne a pris en charge le conseil"
export function describeHistory(entry: HistoryEntry): string {
  const who = personName(entry.author);
  const outcome = entry.detail?.outcome as Outcome | undefined;
  const issue = outcome && OUTCOME_LABEL[outcome] ? ` : ${OUTCOME_LABEL[outcome].toLowerCase()}` : "";
  if (entry.type === "request.taken") return `${who} a pris en charge le conseil`;
  if (entry.type === "request.close_proposed") return `${who} a proposé de clôturer le conseil${issue}`;
  if (entry.type === "request.close_contested") return `${who} a contesté la clôture : ${entry.detail?.reason ?? ""}`;
  // A closure validated by an adviser (one proposed before), or made by a manager before the validation existed
  if (entry.type === "request.closed") return entry.detail?.from === "closing" ? `${who} a validé la clôture${issue}` : `${who} a clôturé le conseil${issue}`;
  if (entry.type === "request.status_changed") {
    const to = entry.detail?.to as RequestStatus | undefined;
    return `${who} a passé le conseil en « ${to && STATUS[to] ? STATUS[to].label : to} »`;
  }
  if (entry.type === "request.reminder") {
    const days = Number(entry.detail?.days) || 5;
    return `Relance automatique : ${days} jours ouvrés sans nouvelle activité`;
  }
  if (entry.type === "request.reopened") return `${who} a rouvert le conseil : ${entry.detail?.reason ?? ""}`;
  if (entry.type === "request.amended") return `${who} a modifié le conseil`;
  return `${who} : ${entry.type}`;
}
