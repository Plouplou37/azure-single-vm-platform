// A fund's official documents (« Documents officiels »), as GET /api/funds/:id/official-documents
// returns them (docs/roles-and-rights.md). Who may do what comes with them: the API decides.

// own: the fund's own category (not a common one); isDefault: « Autres », where a document without
// a category goes; inactive: no more deposits, still shown while it holds documents
export type DocumentCategory = { id: number; name: string; own: boolean; active: boolean; isDefault: boolean };

export type Person = { name: string; email: string };

export type OfficialDocument = {
  id: number;
  documentId: number; // the file: GET /api/documents/:documentId (?preview=1)
  categoryId: number;
  shareClassId: number | null;
  title: string;
  asOf: string; // the date it is for (YYYY-MM-DD)
  replacesId: number | null;
  fileName: string;
  contentType: string;
  size: number;
  createdAt: string;
  createdBy: Person | null;
  archivedAt: string | null; // no longer in force: replaced, or withdrawn
  archivedBy: Person | null;
};

export type OfficialShareClass = { id: number; name: string; isin: string; active: boolean };

export type OfficialDocuments = {
  categories: DocumentCategory[]; // in display order
  documents: OfficialDocument[]; // newest first (by date, then deposit)
  shareClasses: OfficialShareClass[];
  canDeposit: boolean; // deposit, replace, archive, change title, date, share class
  canOrganise: boolean; // the fund's categories, moving documents
  seesArchived: boolean;
};

// --- The explorer (« Documents officiels » tab): folders on the left, a list on the right

// A folder: a category with its number of documents in force. Every active category, an empty one
// included (one line), and an inactive one while it still holds documents in force; in the
// categories' order. "all" and "archives" are the two others.
export type Folder = { category: DocumentCategory; count: number };
export type FolderId = number | "all" | "archives";

export function foldersOf(categories: DocumentCategory[], documents: OfficialDocument[]): Folder[] {
  return categories
    .map((category) => ({ category, count: documents.filter((d) => d.categoryId === category.id && d.archivedAt === null).length }))
    .filter((f) => f.category.active || f.count > 0);
}

export type SortKey = "title" | "asOf";
export type Sort = { key: SortKey; descending: boolean };
export const NEWEST_FIRST: Sort = { key: "asOf", descending: true };

// Case and accents ignored: « kid » finds « KID », « reporting » finds « Réporting »
const plain = (text: string) =>
  text
    .normalize("NFD")
    .replace(/\p{Diacritic}/gu, "")
    .toLowerCase();

// What the list shows: the folder's documents (in force, or the archives), or with a search, the
// documents whose title or file name holds it, in every folder; sorted by the column chosen (the
// order the API gives, newest first, kept between equals)
export function listOf(documents: OfficialDocument[], folder: FolderId, query: string, sort: Sort): OfficialDocument[] {
  const archives = folder === "archives";
  const words = plain(query.trim());
  const list = documents.filter(
    (d) =>
      (d.archivedAt !== null) === archives &&
      (words ? plain(`${d.title} ${d.fileName}`).includes(words) : folder === "all" || archives || d.categoryId === folder),
  );
  const compare = (a: OfficialDocument, b: OfficialDocument) =>
    sort.key === "title" ? a.title.localeCompare(b.title, "fr", { numeric: true, sensitivity: "base" }) : a.asOf.localeCompare(b.asOf);
  return list.map((d, i) => ({ d, i })).sort((x, y) => (sort.descending ? -1 : 1) * compare(x.d, y.d) || x.i - y.i).map((x) => x.d);
}

// The column filters, as in a spreadsheet: the values kept for each column, null for all of them.
// A share class null: the documents for all the fund's share classes.
export type ListFilters = { categories: number[] | null; shareClasses: (number | null)[] | null };
export const NO_FILTERS: ListFilters = { categories: null, shareClasses: null };

export function filterList(documents: OfficialDocument[], filters: ListFilters): OfficialDocument[] {
  return documents.filter(
    (d) => (filters.categories === null || filters.categories.includes(d.categoryId)) && (filters.shareClasses === null || filters.shareClasses.includes(d.shareClassId)),
  );
}

// The document's share class, « Part A · FR0010148007 », or null
export function shareClassText(shareClasses: OfficialShareClass[], id: number | null): string | null {
  const s = id === null ? undefined : shareClasses.find((x) => x.id === id);
  if (!s) return null;
  return `${/^part\b/i.test(s.name) ? s.name : `Part ${s.name}`} · ${s.isin}`;
}

// The latest documents in force, all categories together, for the fund's side module
export function latest(documents: OfficialDocument[], count: number): OfficialDocument[] {
  return documents
    .filter((d) => d.archivedAt === null)
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
    .slice(0, count);
}

// A file name without its extension, as a title to start from
export const titleFromFileName = (name: string) => name.replace(/\.[a-z0-9]{1,5}$/i, "");
