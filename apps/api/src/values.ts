// Small value helpers shared by the pure modules and the routes.

// A positive integer id from a JSON body: a number only ("12" is refused), or null.
// For an id in a URL, a string: routes/helpers.ts idOf.
export const positiveId = (raw: unknown): number | null => (typeof raw === "number" && Number.isSafeInteger(raw) && raw > 0 ? raw : null);

// A DATETIME column as an ISO string (mysql2 gives a Date), or null
export const iso = (v: unknown): string | null => (v instanceof Date ? v.toISOString() : v == null ? null : String(v));
