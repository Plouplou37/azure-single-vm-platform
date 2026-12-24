// A fund's organisations (linked on the manager or the adviser side), its lead managers, its share
// classes and its contacts, as the screens send them. Pure functions, tested on their own; the
// routes check the rest against the database (the organisation linked, a lead manager following
// the fund on the manager side, an ISIN not taken).
import { SIDES, type Side } from "./access.ts";
import { EMAIL } from "./accounts.ts";
import { cleanText, isValidIsin } from "./requests.ts";
import { positiveId } from "./values.ts";

export const LIMITS = { name: 200, shareClass: 50, ticker: 40, role: 100, email: 254, phone: 40 };

// At most two lead managers per fund (« gérants principaux »)
export const MAX_LEADS = 2;

type Parsed<T> = { ok: true; value: T } | { ok: false; error: string };

export type FundLink = { organisationId: number; side: Side };
export type ShareClass = { name: string; isin: string; bloombergTicker: string | null; currency: string; active: boolean };
export type FundContact = { name: string; role: string | null; email: string | null; phone: string | null };

const PHONE = /^[0-9 +().-]+$/;
// A Bloomberg ticker: letters, digits, spaces, "/", "." and "-" ("SANMAXA FP Equity", "BRK/B US")
const TICKER = /^[A-Za-z0-9][A-Za-z0-9 ./-]*$/;
// A currency: three letters (ISO 4217: EUR, USD, CHF…)
const CURRENCY = /^[A-Z]{3}$/;


// An optional text field: absent or blank gives null; otherwise cleaned, or undefined when too long
function optional(raw: unknown, max: number): string | null | undefined {
  if (raw === undefined || raw === null) return null;
  if (typeof raw !== "string") return undefined;
  if (raw.trim() === "") return null;
  return cleanText(raw, max) ?? undefined;
}

// An organisation to link to a fund, on the manager side (it manages the fund) or the adviser side
export function parseFundLink(body: unknown): Parsed<FundLink> {
  const b = (body ?? {}) as Record<string, unknown>;
  const organisationId = positiveId(b.organisationId);
  if (organisationId === null) return { ok: false, error: "invalid_organisation" };
  if (!SIDES.includes(b.side as Side)) return { ok: false, error: "invalid_side" };
  return { ok: true, value: { organisationId, side: b.side as Side } };
}

// The fund's lead managers: account ids, none to MAX_LEADS, each once (order kept)
export function parseLeads(body: unknown): Parsed<number[]> {
  const raw = (body as Record<string, unknown> | null | undefined)?.userIds;
  if (!Array.isArray(raw)) return { ok: false, error: "invalid_lead_manager" };
  const ids = raw.map(positiveId);
  if (ids.some((id) => id === null)) return { ok: false, error: "invalid_lead_manager" };
  const unique = [...new Set(ids as number[])];
  if (unique.length > MAX_LEADS) return { ok: false, error: "too_many_leads" };
  return { ok: true, value: unique };
}

// A share class: its name (A, I, S…, one line, 50 characters at most), its ISIN (spaces ignored,
// upper case, check digit verified), its Bloomberg ticker (optional, spaces collapsed), its
// currency (three letters, upper case) and whether it is open (active, true when not given)
export function parseShareClass(body: unknown): Parsed<ShareClass> {
  const b = (body ?? {}) as Record<string, unknown>;
  const name = cleanText(b.name, LIMITS.shareClass);
  if (!name || name.includes("\n")) return { ok: false, error: "invalid_share_class_name" };
  const isin = typeof b.isin === "string" ? b.isin.replace(/\s+/g, "").toUpperCase() : "";
  if (!isValidIsin(isin)) return { ok: false, error: "invalid_isin" };
  const rawTicker = optional(b.bloombergTicker, LIMITS.ticker);
  const ticker = typeof rawTicker === "string" ? rawTicker.replace(/\s+/g, " ") : rawTicker;
  if (ticker === undefined || (ticker !== null && !TICKER.test(ticker))) return { ok: false, error: "invalid_bloomberg_ticker" };
  const currency = typeof b.currency === "string" ? b.currency.trim().toUpperCase() : "";
  if (!CURRENCY.test(currency)) return { ok: false, error: "invalid_currency" };
  if (b.active !== undefined && typeof b.active !== "boolean") return { ok: false, error: "invalid_request" };
  return { ok: true, value: { name, isin, bloombergTicker: ticker, currency, active: b.active ?? true } };
}

// A contact: a name, and optionally a role, an e-mail address and a phone number
export function parseContact(body: unknown): Parsed<FundContact> {
  const b = (body ?? {}) as Record<string, unknown>;
  const name = cleanText(b.name, LIMITS.name);
  if (!name || name.includes("\n")) return { ok: false, error: "invalid_contact_name" };
  const role = optional(b.role, LIMITS.role);
  if (role === undefined || role?.includes("\n")) return { ok: false, error: "invalid_contact_role" };
  const email = optional(b.email, LIMITS.email);
  if (email === undefined || (email !== null && !EMAIL.test(email))) return { ok: false, error: "invalid_email" };
  const phone = optional(b.phone, LIMITS.phone);
  if (phone === undefined || (phone !== null && !PHONE.test(phone))) return { ok: false, error: "invalid_phone" };
  return { ok: true, value: { name, role, email: email?.toLowerCase() ?? null, phone } };
}
