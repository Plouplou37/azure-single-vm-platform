import type { Request, RequestHandler, Response } from "express";
import { rateLimit } from "express-rate-limit";
import { audit, type Actor } from "../audit.ts";
import type { Db } from "../db.ts";
import { roleOf, type SessionUser } from "../sessions.ts";

// The signed-in user (set in app.ts from the session cookie), or null
export const userOf = (res: Response): SessionUser | null => (res.locals.user as SessionUser | null) ?? null;

// Who, and from where, for the audit trail
export const actorOf = (res: Response): Actor => {
  const user = userOf(res);
  return user ? { id: user.id, email: user.email, role: roleOf(user) } : null;
};
export const ipOf = (req: Request): string | undefined => req.ip;

// Routes for signed-in users only
export const signedIn: RequestHandler = (_req, res, next) => {
  if (!userOf(res)) return fail(res, 401, "not_signed_in");
  next();
};

// A positive whole number from the URL or the body, or null
export const idOf = (raw: unknown): number | null => {
  if (typeof raw === "number" && Number.isSafeInteger(raw) && raw > 0) return raw;
  return typeof raw === "string" && /^[1-9]\d{0,15}$/.test(raw) ? Number(raw) : null;
};

// The values of a query parameter, comma-separated (status=new,in_progress), distinct: [] when
// absent, null when it is not a single string or holds more than `max` of them
export const valuesOf = (raw: unknown, max = 50): string[] | null => {
  if (raw === undefined) return [];
  if (typeof raw !== "string") return null;
  const values = [...new Set(raw.split(",").map((v) => v.trim()).filter(Boolean))];
  return values.length > max ? null : values;
};

// The same, each an id: null when one is not
export const idValuesOf = (raw: unknown, max = 50): number[] | null => {
  const values = valuesOf(raw, max);
  if (!values) return null;
  const ids = values.map(idOf);
  return ids.some((id) => id === null) ? null : (ids as number[]);
};

// A list of distinct ids from the JSON body, at most `max`: [] when absent, null when malformed
export const idsOf = (raw: unknown, max: number): number[] | null => {
  if (raw === undefined || raw === null) return [];
  if (!Array.isArray(raw) || raw.length > max) return null;
  const ids = raw.map(idOf);
  if (ids.some((id) => id === null)) return null;
  return [...new Set(ids as number[])];
};

// A text field of the JSON body, or "" (never undefined, never an object)
export const field = (body: unknown, name: string): string => {
  const value = (body as Record<string, unknown> | undefined)?.[name];
  return typeof value === "string" ? value : "";
};

// A name from the body: trimmed, spaces collapsed, 1 to 200 characters, or null
export const nameOf = (body: unknown): string | null => {
  const name = field(body, "name").trim().replace(/\s+/g, " ");
  return name.length >= 1 && name.length <= 200 ? name : null;
};

// An error answer: a code the pages turn into a French message, never internal details
export function fail(res: Response, status: number, error: string): void {
  res.status(status).json({ error });
}

export const unavailable = (res: Response): void => fail(res, 503, "database_unavailable");

// A refused access, recorded in the audit trail: an existing fund or request the user cannot see
// (an id typed in the URL), a page or a change their account does not allow. The caller then
// answers as usual (404 for something that must not be revealed, 403 otherwise).
export async function recordDenied(
  db: Db,
  req: Request,
  res: Response,
  context: { object?: { type: string; id: number } | undefined; fundId?: number | null | undefined; reason: string },
): Promise<void> {
  await audit(db, {
    action: "access.denied",
    outcome: "denied",
    actor: actorOf(res),
    ip: ipOf(req),
    object: context.object,
    fundId: context.fundId,
    detail: { reason: context.reason, method: req.method, path: req.originalUrl.slice(0, 200) },
  });
}

// Per IP address, on top of the per-account lock: slows down anyone trying many passwords,
// codes or e-mail addresses. The counters are in memory: fine for one API container.
export const limit = (perQuarterHour: number) =>
  rateLimit({
    windowMs: 15 * 60 * 1000,
    limit: perQuarterHour,
    standardHeaders: "draft-8",
    legacyHeaders: false,
    message: { error: "too_many_requests" },
  });
