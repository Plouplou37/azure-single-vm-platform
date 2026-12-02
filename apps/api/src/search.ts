// The search box of the top bar (results under it, as one types): what is searched, and how the
// text typed becomes a LIKE pattern. Columns use utf8mb4_0900_ai_ci: case and accents are ignored
// ("societe" finds "Société").

export const MIN_LENGTH = 2; // one letter would match nearly everything
export const MAX_LENGTH = 100;
export const SHOWN = 5; // of each kind; the box says when there are more

// The text searched: trimmed, spaces collapsed, 100 characters at most; null when too short
export function searchText(raw: unknown): string | null {
  if (typeof raw !== "string") return null;
  const text = raw.trim().replace(/\s+/g, " ").slice(0, MAX_LENGTH).trim();
  return text.length >= MIN_LENGTH ? text : null;
}

// Anywhere in the column; %, _ and \ typed by the user are searched as such
export const likePattern = (text: string) => `%${text.replace(/[%_\\]/g, "\\$&")}%`;
