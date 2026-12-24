// A fund's official documents (docs/roles-and-rights.md), as the screens send them: publishing files
// already uploaded (one or several at once), changing one, naming a category. Pure functions,
// tested on their own; the routes (routes/official-documents.ts) check the rest against the
// database (the file is the sender's, unattached, on this fund; the category and the share class
// belong to it).
import { dayOf } from "./access.ts";
import { cleanText } from "./requests.ts";
import { positiveId } from "./values.ts";

export const LIMITS = { title: 200, category: 100 };
export const MAX_ITEMS = 20; // files published at once

type Parsed<T> = { ok: true; value: T } | { ok: false; error: string };

// categoryId null: « Autres » (no guessing: the depositor chooses, or it goes there);
// title null: the file's name; asOf null: today
export type PublishItem = { documentId: number; categoryId: number | null; shareClassId: number | null; title: string | null; asOf: string | null };

// Only the fields sent change; shareClassId null: no share class any more
export type DocumentEdit = { categoryId?: number; shareClassId?: number | null; title?: string; asOf?: string };

// A one-line text, cleaned, within `max` characters, or null
function oneLine(raw: unknown, max: number): string | null {
  const text = cleanText(raw, max);
  return text && !text.includes("\n") ? text.replace(/\s+/g, " ") : null;
}

// An optional id: absent or null gives null, otherwise a positive id or undefined (invalid)
function optionalId(raw: unknown): number | null | undefined {
  if (raw === undefined || raw === null) return null;
  return positiveId(raw) ?? undefined;
}

export function parsePublish(body: unknown): Parsed<PublishItem[]> {
  const items = (body as Record<string, unknown> | null | undefined)?.items;
  if (!Array.isArray(items) || items.length === 0 || items.length > MAX_ITEMS) return { ok: false, error: "official_documents_count" };
  const parsed: PublishItem[] = [];
  for (const raw of items) {
    const b = (raw ?? {}) as Record<string, unknown>;
    const documentId = positiveId(b.documentId);
    if (documentId === null || parsed.some((p) => p.documentId === documentId)) return { ok: false, error: "invalid_official_file" };
    const categoryId = optionalId(b.categoryId);
    if (categoryId === undefined) return { ok: false, error: "invalid_document_category" };
    const shareClassId = optionalId(b.shareClassId);
    if (shareClassId === undefined) return { ok: false, error: "invalid_share_class" };
    let title: string | null = null;
    if (b.title !== undefined && b.title !== null && b.title !== "") {
      title = oneLine(b.title, LIMITS.title);
      if (!title) return { ok: false, error: "invalid_document_title" };
    }
    let asOf: string | null = null;
    if (b.asOf !== undefined && b.asOf !== null && b.asOf !== "") {
      asOf = dayOf(b.asOf);
      if (!asOf) return { ok: false, error: "invalid_document_date" };
    }
    parsed.push({ documentId, categoryId, shareClassId, title, asOf });
  }
  return { ok: true, value: parsed };
}

export function parseEdit(body: unknown): Parsed<DocumentEdit> {
  const b = (body ?? {}) as Record<string, unknown>;
  const edit: DocumentEdit = {};
  if (b.categoryId !== undefined) {
    const id = positiveId(b.categoryId);
    if (id === null) return { ok: false, error: "invalid_document_category" };
    edit.categoryId = id;
  }
  if (b.shareClassId !== undefined) {
    const id = optionalId(b.shareClassId);
    if (id === undefined) return { ok: false, error: "invalid_share_class" };
    edit.shareClassId = id;
  }
  if (b.title !== undefined) {
    const title = oneLine(b.title, LIMITS.title);
    if (!title) return { ok: false, error: "invalid_document_title" };
    edit.title = title;
  }
  if (b.asOf !== undefined) {
    const asOf = dayOf(b.asOf);
    if (!asOf) return { ok: false, error: "invalid_document_date" };
    edit.asOf = asOf;
  }
  if (Object.keys(edit).length === 0) return { ok: false, error: "invalid_request" };
  return { ok: true, value: edit };
}

// A category: its name (one line, 100 characters at most), and whether it is in use (active).
// `create`: a new one needs its name; a change sends the name, active, or both.
export function parseCategory(body: unknown, create: boolean): Parsed<{ name?: string; active?: boolean }> {
  const b = (body ?? {}) as Record<string, unknown>;
  const change: { name?: string; active?: boolean } = {};
  if (b.name !== undefined || create) {
    const name = oneLine(b.name, LIMITS.category);
    if (!name) return { ok: false, error: "invalid_category_name" };
    change.name = name;
  }
  if (b.active !== undefined) {
    if (typeof b.active !== "boolean") return { ok: false, error: "invalid_request" };
    change.active = b.active;
  }
  if (Object.keys(change).length === 0) return { ok: false, error: "invalid_request" };
  return { ok: true, value: change };
}
