// What the home page shows of the user's conseils and funds: the conseils waiting for them, by
// what they have to do; the funds with no conseil for a while; each fund's figures.
import type { Category } from "@/entities/publication";
import type { RequestSummary } from "@/entities/request";

// GET /api/funds/activity: the funds of the ranges the user follows, over the last 12 months
export type FundActivity = {
  id: number;
  name: string;
  side: "adviser" | "manager";
  sent: number;
  accepted: number; // in full or adapted
  refused: number;
  openRequests: number;
  lastSentAt: string | null;
};

// GET /api/publications/latest: the last publication of each category the user sees
export type LatestPublication = {
  category: Category;
  last: { id: number; title: string; publishedAt: string };
  lastYear: number;
};

export const SILENT_DAYS = 30; // a fund without a conseil for this long is an alert
export const WAITING_DAYS = 7; // a conseil waiting for the user this long is marked

const DAY_MS = 86_400_000;
export const daysSince = (iso: string, now: Date) => Math.max(0, Math.floor((now.getTime() - Date.parse(iso)) / DAY_MS));

// Today in Paris, YYYY-MM-DD, to compare with a desired date
export const parisToday = (now: Date) =>
  new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Paris", year: "numeric", month: "2-digit", day: "2-digit" }).format(now);

export type TodoGroup = { key: string; title: string; rows: RequestSummary[] };

// What the user has to do, in this order. Managers: take the conseils sent, finish the ones in
// analysis. Advisers: validate the closures proposed, answer the managers, send their drafts.
const GROUPS: { key: string; title: string; match: (r: RequestSummary) => boolean }[] = [
  { key: "to_take", title: "À prendre en charge", match: (r) => r.mySide === "manager" && r.status === "new" },
  { key: "in_analysis", title: "En analyse", match: (r) => r.mySide === "manager" && r.status === "in_progress" },
  { key: "to_validate", title: "Clôtures à valider", match: (r) => r.mySide === "adviser" && r.status === "closing" },
  { key: "to_answer", title: "En attente de votre réponse", match: (r) => r.mySide === "adviser" && r.status === "waiting_adviser" },
  { key: "drafts", title: "Brouillons à envoyer", match: (r) => r.status === "draft" },
];

// The groups that have something, each with the urgent conseils first, then the ones waiting longest
export function todoGroups(rows: RequestSummary[]): TodoGroup[] {
  const order = (a: RequestSummary, b: RequestSummary) =>
    Number(b.urgency === "high") - Number(a.urgency === "high") || Date.parse(a.updatedAt) - Date.parse(b.updatedAt);
  return GROUPS.map((g) => ({ key: g.key, title: g.title, rows: rows.filter(g.match).sort(order) })).filter((g) => g.rows.length > 0);
}

// A conseil's desired date gone by
export const overdue = (r: Pick<RequestSummary, "desiredOn" | "status">, today: string) =>
  r.status !== "closed" && r.status !== "closing" && r.desiredOn !== null && r.desiredOn < today;

// The funds with no conseil sent for SILENT_DAYS days, those that never had one first, then the
// longest silent. days: null when there never was one.
export function silentFunds(funds: FundActivity[], now: Date): { fund: FundActivity; days: number | null }[] {
  return funds
    .map((fund) => ({ fund, days: fund.lastSentAt ? daysSince(fund.lastSentAt, now) : null }))
    .filter((s) => s.days === null || s.days >= SILENT_DAYS)
    .sort((a, b) => (b.days ?? Infinity) - (a.days ?? Infinity) || a.fund.name.localeCompare(b.fund.name, "fr"));
}

// The share of the decided conseils refused, in %; null when none was decided yet
export const refusalRate = (f: Pick<FundActivity, "accepted" | "refused">) =>
  f.accepted + f.refused === 0 ? null : Math.round((100 * f.refused) / (f.accepted + f.refused));
