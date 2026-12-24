// GET /api/search?q= (the conseils come from GET /api/requests?q=, with their own type)
import type { Category, PublicationStatus } from "@/entities/publication";

type Page<T> = { rows: T[]; more: boolean };

export type SearchResults = {
  funds: Page<{ id: number; name: string; active: boolean; shareClass: string | null }>; // shareClass: the one that matched, "Part I · FR…"
  documents: Page<{
    id: number;
    fund: { id: number; name: string };
    title: string;
    fileName: string;
    category: string;
    asOf: string; // YYYY-MM-DD
    archived: boolean;
  }>;
  publications: Page<{ id: number; category: Category; title: string; status: PublicationStatus; publishedAt: string | null }>;
};

export const SHOWN = 5; // of each kind, as the API
export const MIN_LENGTH = 2;
export const DELAY_MS = 250; // after the last key typed

// The text searched, as the API reads it: trimmed, spaces collapsed
export const searchText = (q: string) => q.trim().replace(/\s+/g, " ").slice(0, 100).trim();
