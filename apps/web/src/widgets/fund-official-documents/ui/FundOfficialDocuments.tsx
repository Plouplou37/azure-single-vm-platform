"use client";
// A fund's official documents (docs/roles-and-rights.md), as a small file explorer: the categories
// as folders on the left (« Tous » first, « Archives » last for those who see them), the documents
// of the folder open as a list on the right: their name in full, sorted by a column, filtered on
// Catégorie and Part as in a spreadsheet (ColumnFilter), searched by name. On a phone the folders
// are a drop-down list and each document a card.
// - everyone following the fund sees and downloads those in force (a click: the preview);
// - its managers deposit (files dropped onto the list: the folder open; onto a folder: that one;
//   the « Déposer » button: the folder open, chosen in the dialog from « Tous »; no guessing,
//   none: Autres), change, replace, archive, and see the archives;
// - its lead managers and the administrators also move documents (a row dragged onto a folder, or
//   « Déplacer » in its menu on a phone) and create the fund's own categories.
// A file dropped anywhere else on the page is never opened by the browser in place of the site.
// The API decides who may do what (canDeposit, canOrganise, seesArchived) and checks it again.
import { useCallback, useEffect, useState, type DragEvent, type ReactNode } from "react";
import {
  IoAdd,
  IoArchiveOutline,
  IoChevronDown,
  IoChevronUp,
  IoCloudUploadOutline,
  IoDocumentTextOutline,
  IoDownloadOutline,
  IoFileTrayFullOutline,
  IoFolderOpenOutline,
  IoFolderOutline,
  IoSearchOutline,
} from "react-icons/io5";
import { documentKind, DocumentPreview, formatSize, isPreviewable } from "@/entities/document";
import {
  filterList,
  foldersOf,
  listOf,
  NEWEST_FIRST,
  NO_FILTERS,
  shareClassText,
  type DocumentCategory,
  type FolderId,
  type ListFilters,
  type OfficialDocument,
  type OfficialDocuments,
  type Sort,
  type SortKey,
} from "@/entities/official-document";
import { api } from "@/shared/api";
import { errorMessage, frenchDay, parisTime } from "@/shared/lib";
import {
  ActionMenu,
  Alert,
  Button,
  buttonClass,
  ColumnFilter,
  ConfirmDialog,
  Dialog,
  FIELD_CLASS,
  Loading,
  Note,
  SELECT_CLASS,
  StatusPill,
  Table,
  TBody,
  Td,
  Th,
  THead,
  Tr,
  useToast,
  type FilterOption,
  type MenuAction,
} from "@/shared/ui";
import { DepositDialog } from "./DepositDialog";
import { CategoryDialog, EditDialog, ReplaceDialog } from "./DocumentDialogs";

const DOCUMENT_TYPE = "application/x-overlook-official-document"; // what is dragged when a document moves
const NOT_DEPOSITOR = "Seuls les gérants qui suivent ce fonds déposent ses documents officiels.";
const hasFiles = (e: { dataTransfer: DataTransfer | null }) => Boolean(e.dataTransfer?.types.includes("Files"));

// "2026-11-12" today in Paris, for the default dates
const parisToday = () => new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Paris" }).format(new Date());

export type OpenDocument = (document: OfficialDocument, category: string, shareClass: string | null) => void;

type Dialogs =
  | { kind: "deposit"; categoryId: number | null; files: File[]; key: number }
  | { kind: "edit"; document: OfficialDocument }
  | { kind: "replace"; document: OfficialDocument }
  | { kind: "archive"; document: OfficialDocument }
  | { kind: "category"; category: DocumentCategory | null }
  | { kind: "preview"; document: OfficialDocument }
  | null;

// One line of the folder list: the folder open stands out; one something can be dropped on, too
function FolderButton({
  icon,
  name,
  count,
  current,
  target,
  muted = false,
  onClick,
  drop,
}: {
  icon: ReactNode;
  name: ReactNode;
  count: number;
  current: boolean;
  target: boolean;
  muted?: boolean;
  onClick: () => void;
  drop?: { over: (e: DragEvent) => void; leave: () => void; drop: (e: DragEvent) => void };
}) {
  return (
    <button
      type="button"
      aria-current={current ? "true" : undefined}
      onClick={onClick}
      onDragOver={drop?.over}
      onDragLeave={drop?.leave}
      onDrop={drop?.drop}
      className={`flex w-full min-w-0 items-center gap-2 rounded-md px-2.5 py-1.5 text-left text-sm transition-colors ${
        current ? "bg-bleu-atlantis/10 font-medium text-bleu-atlantis" : muted ? "text-content-muted hover:bg-surface-hover" : "hover:bg-surface-hover"
      } ${target ? "bg-bleu-atlantis/5 ring-2 ring-bleu-atlantis/40" : ""}`}
    >
      <span className="shrink-0" aria-hidden>
        {icon}
      </span>
      <span className="min-w-0 flex-1 truncate">{name}</span>
      <span className="shrink-0 text-xs tabular-nums text-content-muted">{count}</span>
    </button>
  );
}

export function FundOfficialDocuments({ fundId, onOpen, selectedId = null }: { fundId: number; onOpen?: OpenDocument; selectedId?: number | null }) {
  const toast = useToast();
  const [data, setData] = useState<OfficialDocuments | null>(null);
  const [error, setError] = useState("");
  const [folder, setFolder] = useState<FolderId>("all");
  const [query, setQuery] = useState("");
  const [sort, setSort] = useState<Sort>(NEWEST_FIRST);
  const [filters, setFilters] = useState<ListFilters>(NO_FILTERS); // the column filters (Catégorie, Part)
  const [dialog, setDialog] = useState<Dialogs>(null);
  const [over, setOver] = useState<FolderId | "list" | null>(null); // what something is dragged over
  const [busy, setBusy] = useState(false);

  // The archives come with the rest for those who see them (the API ignores ?archived=1 otherwise)
  const load = useCallback(async () => {
    const result = await api<OfficialDocuments>(`/funds/${fundId}/official-documents?archived=1`);
    if (result.ok) setData(result.data);
    else setError(errorMessage(result.error));
  }, [fundId]);
  useEffect(() => void load(), [load]);

  // While this list is shown, a file dropped anywhere (beside the list, on a dialog, on the margins)
  // must not be opened by the browser in place of the site: its default is cancelled everywhere
  useEffect(() => {
    const guard = (e: globalThis.DragEvent) => {
      if (hasFiles(e)) e.preventDefault();
    };
    window.addEventListener("dragover", guard);
    window.addEventListener("drop", guard);
    return () => {
      window.removeEventListener("dragover", guard);
      window.removeEventListener("drop", guard);
    };
  }, []);

  if (!data) return error ? <Alert>{error}</Alert> : <Loading />;

  const { categories, documents, shareClasses, canDeposit, canOrganise, seesArchived } = data;
  const folders = foldersOf(categories, documents);
  const inForce = documents.filter((d) => d.archivedAt === null).length;
  const archivedCount = documents.length - inForce;
  // A folder gone since (a category deactivated and emptied): back to « Tous »
  const shown: FolderId =
    folder === "all" || (folder === "archives" && seesArchived) || folders.some((f) => f.category.id === folder) ? folder : "all";
  const shownCategory = typeof shown === "number" ? (categories.find((c) => c.id === shown) ?? null) : null;
  const searching = query.trim() !== "";
  const mixed = searching || shownCategory === null; // documents of several categories: the column says which
  const withClasses = shareClasses.length > 0;
  const categoryName = (id: number) => categories.find((c) => c.id === id)?.name ?? "";
  const classText = (d: OfficialDocument) => shareClassText(shareClasses, d.shareClassId);
  const shareName = (id: number | null) => (id === null ? "Toutes les parts" : (shareClasses.find((s) => s.id === id)?.name ?? ""));
  // The folder's (or the search's) documents, then the column filters of the columns shown
  const unfiltered = listOf(documents, shown, query, sort);
  const applied: ListFilters = { categories: mixed ? filters.categories : null, shareClasses: withClasses ? filters.shareClasses : null };
  const filtering = applied.categories !== null || applied.shareClasses !== null;
  const list = filterList(unfiltered, applied);
  // Each column filter offers the values its column holds here, with their number of documents
  const optionsOf = <T extends number | null>(valueOf: (d: OfficialDocument) => T, labelOf: (v: T) => string, order: T[]): FilterOption<T>[] =>
    order.map((value) => ({ value, label: labelOf(value), count: unfiltered.filter((d) => valueOf(d) === value).length })).filter((o) => o.count > 0);
  const categoryOptions = optionsOf((d) => d.categoryId, categoryName, categories.map((c) => c.id));
  const classOptions = optionsOf<number | null>((d) => d.shareClassId, shareName, [null, ...shareClasses.map((s) => s.id)]);
  const activeCategories = categories.filter((c) => c.active);
  const openShareClasses = shareClasses.filter((s) => s.active);
  const today = parisToday();

  const open = (d: OfficialDocument) => (onOpen ? onOpen(d, categoryName(d.categoryId), classText(d)) : setDialog({ kind: "preview", document: d }));

  async function move(documentId: number, category: DocumentCategory) {
    const d = documents.find((x) => x.id === documentId);
    if (!d || d.categoryId === category.id) return;
    setBusy(true);
    const result = await api(`/funds/${fundId}/official-documents/${d.id}`, { categoryId: category.id });
    setBusy(false);
    if (!result.ok) return toast(errorMessage(result.error), "error");
    toast(`« ${d.title} » est dans ${category.name}`);
    void load();
  }

  async function archive(d: OfficialDocument) {
    setBusy(true);
    const result = await api(`/funds/${fundId}/official-documents/${d.id}/archive`, {});
    setBusy(false);
    setDialog(null);
    if (!result.ok) return toast(errorMessage(result.error), "error");
    toast("Document retiré : il reste dans les archives");
    void load();
  }

  // The deposit dialog, with these files already on their way, in this category (Autres or none:
  // chosen in the dialog, Autres by default)
  const depositIn = (category: DocumentCategory | null, files: File[]) => {
    if (!canDeposit) return toast(NOT_DEPOSITOR, "error");
    if (category && !category.active) return toast("Cette catégorie est désactivée : déposez ailleurs.", "error");
    setDialog({ kind: "deposit", categoryId: category && !category.isDefault ? category.id : null, files, key: Date.now() });
  };

  // A folder: files from the computer are deposited there, a document dragged from the list moves there
  const folderDrop = (category: DocumentCategory) => ({
    over: (e: DragEvent) => {
      const document = e.dataTransfer.types.includes(DOCUMENT_TYPE);
      if (!hasFiles(e) && !document) return;
      e.preventDefault();
      e.stopPropagation();
      setOver(category.active && ((canDeposit && hasFiles(e)) || (canOrganise && document)) ? category.id : null);
    },
    leave: () => setOver(null),
    drop: (e: DragEvent) => {
      e.preventDefault();
      e.stopPropagation();
      setOver(null);
      const moved = e.dataTransfer.getData(DOCUMENT_TYPE);
      if (moved) return canOrganise && category.active ? void move(Number(moved), category) : undefined;
      const files = [...e.dataTransfer.files];
      if (files.length) depositIn(category, files);
    },
  });

  // The list: files from the computer go to the folder open (from « Tous »: chosen in the dialog).
  // A dialog already open takes its own drops (its events also bubble here, through React).
  const listDrop = {
    over: (e: DragEvent) => {
      if (!hasFiles(e)) return;
      e.preventDefault();
      setOver(canDeposit && shown !== "archives" ? "list" : null);
    },
    leave: (e: DragEvent) => {
      if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setOver(null);
    },
    drop: (e: DragEvent) => {
      if (!hasFiles(e)) return;
      e.preventDefault();
      setOver(null);
      if (dialog || shown === "archives") return;
      depositIn(shownCategory, [...e.dataTransfer.files]);
    },
  };

  const actionsFor = (d: OfficialDocument): MenuAction[] => {
    if (d.archivedAt) return [];
    const items: MenuAction[] = [];
    if (canDeposit || canOrganise) {
      const label = canDeposit && canOrganise ? "Modifier ou déplacer" : canDeposit ? "Modifier" : "Déplacer";
      items.push({ label, onClick: () => setDialog({ kind: "edit", document: d }) });
    }
    if (canDeposit) {
      items.push({ label: "Remplacer par une nouvelle version", onClick: () => setDialog({ kind: "replace", document: d }) });
      items.push({ label: "Retirer (archiver)", danger: true, onClick: () => setDialog({ kind: "archive", document: d }) });
    }
    return items;
  };

  // A column the list can be sorted by: a click sorts by it, a second one the other way
  const sortable = (key: SortKey, label: string, cellClass = "") => {
    const active = sort.key === key;
    return (
      <Th className={cellClass} aria-sort={active ? (sort.descending ? "descending" : "ascending") : "none"}>
        <button
          type="button"
          onClick={() => setSort((s) => (s.key === key ? { key, descending: !s.descending } : { key, descending: key === "asOf" }))}
          className="inline-flex items-center gap-1 uppercase tracking-[0.08em] hover:underline"
        >
          {label}
          {active && (sort.descending ? <IoChevronDown className="h-3 w-3" aria-hidden /> : <IoChevronUp className="h-3 w-3" aria-hidden />)}
        </button>
      </Th>
    );
  };

  const title = searching
    ? `Résultats pour « ${query.trim()} »`
    : shown === "all"
      ? "Tous les documents"
      : shown === "archives"
        ? "Archives"
        : (shownCategory?.name ?? "");
  const empty = filtering && unfiltered.length > 0
    ? "Aucun document avec ces filtres."
    : searching
    ? `Aucun document ne correspond à « ${query.trim()} ».`
    : shown === "archives"
      ? "Aucun document archivé."
      : shown === "all"
        ? "Aucun document officiel pour ce fonds pour l'instant."
        : "Aucun document dans cette catégorie.";

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <label className="relative min-w-0 sm:w-80">
          <span className="sr-only">Rechercher un document</span>
          <IoSearchOutline className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-content-muted" aria-hidden />
          <input type="search" value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Rechercher un document…" className={`${FIELD_CLASS} pl-9`} />
        </label>
        {canDeposit && shown !== "archives" && (
          <Button icon={<IoCloudUploadOutline className="h-4 w-4" />} onClick={() => depositIn(shownCategory, [])}>
            Déposer des documents
          </Button>
        )}
      </div>
      {canOrganise && <Note className="hidden text-xs md:block">Pour déplacer un document, glissez sa ligne sur un dossier.</Note>}
      {canOrganise && !canDeposit && (
        <Note className="text-xs">
          Vous classez les documents de ce fonds (déplacer, catégories) ; ce sont les gérants qui le suivent qui les déposent, les remplacent ou les retirent.
        </Note>
      )}

      <div className="flex flex-col gap-3 md:grid md:grid-cols-[13rem_minmax(0,1fr)] md:items-start md:gap-4">
        {/* The folders: a list from md up, a drop-down on phones */}
        <nav aria-label="Dossiers" className="hidden md:flex md:flex-col md:gap-0.5 md:border-r md:pr-3">
          <FolderButton
            icon={<IoFileTrayFullOutline className="h-4 w-4" />}
            name="Tous"
            count={inForce}
            current={shown === "all" && !searching}
            target={false}
            onClick={() => {
              setFolder("all");
              setQuery("");
            }}
          />
          {folders.map(({ category, count }) => (
            <FolderButton
              key={category.id}
              icon={shown === category.id ? <IoFolderOpenOutline className="h-4 w-4" /> : <IoFolderOutline className="h-4 w-4" />}
              name={
                <>
                  {category.name}
                  {!category.active && <span className="text-xs"> (désactivée)</span>}
                </>
              }
              count={count}
              current={shown === category.id && !searching}
              target={over === category.id}
              muted={!category.active}
              onClick={() => {
                setFolder(category.id);
                setQuery("");
              }}
              drop={folderDrop(category)}
            />
          ))}
          {seesArchived && (
            <div className="mt-2 border-t pt-2">
              <FolderButton
                icon={<IoArchiveOutline className="h-4 w-4" />}
                name="Archives"
                count={archivedCount}
                current={shown === "archives" && !searching}
                target={false}
                muted
                onClick={() => {
                  setFolder("archives");
                  setQuery("");
                }}
              />
            </div>
          )}
          {canOrganise && (
            <button
              type="button"
              onClick={() => setDialog({ kind: "category", category: null })}
              className="mt-2 inline-flex items-center gap-2 rounded-md px-2.5 py-1.5 text-left text-sm text-bleu-atlantis hover:bg-surface-hover"
            >
              <IoAdd className="h-4 w-4" aria-hidden />
              Nouvelle catégorie
            </button>
          )}
        </nav>

        <div className="flex flex-col gap-2 md:hidden">
          <label className="flex flex-col gap-1">
            <span className="text-xs font-medium text-content-secondary">Dossier</span>
            <select
              value={String(shown)}
              onChange={(e) => {
                const v = e.target.value;
                setFolder(v === "all" || v === "archives" ? v : Number(v));
                setQuery("");
              }}
              className={SELECT_CLASS}
            >
              <option value="all">Tous ({inForce})</option>
              {folders.map(({ category, count }) => (
                <option key={category.id} value={category.id}>
                  {category.name}
                  {category.active ? "" : " (désactivée)"} ({count})
                </option>
              ))}
              {seesArchived && <option value="archives">Archives ({archivedCount})</option>}
            </select>
          </label>
          {canOrganise && (
            <Button variant="outlined" size="sm" icon={<IoAdd className="h-4 w-4" />} onClick={() => setDialog({ kind: "category", category: null })}>
              Nouvelle catégorie
            </Button>
          )}
        </div>

        <section
          aria-label={title}
          onDragOver={listDrop.over}
          onDragLeave={listDrop.leave}
          onDrop={listDrop.drop}
          className={`flex min-w-0 flex-col gap-3 rounded-lg transition-colors ${over === "list" ? "bg-bleu-atlantis/5 ring-2 ring-bleu-atlantis/30" : ""}`}
        >
          <div className="flex min-h-8 items-center justify-between gap-2">
            <h3 className="flex min-w-0 flex-wrap items-center gap-2 text-sm font-medium">
              <span className="truncate">{title}</span>
              <span className="text-xs font-normal tabular-nums text-content-muted">{list.length}</span>
              {shownCategory?.own && !searching && <StatusPill tone="info">Propre au fonds</StatusPill>}
              {shownCategory && !shownCategory.active && !searching && <StatusPill tone="neutral">Désactivée</StatusPill>}
              {filtering && (
                <button type="button" onClick={() => setFilters(NO_FILTERS)} className="text-xs font-normal text-bleu-atlantis hover:underline">
                  Effacer les filtres
                </button>
              )}
            </h3>
            {canOrganise && shownCategory?.own && !searching && (
              <ActionMenu
                label={`Catégorie ${shownCategory.name}`}
                actions={[{ label: "Renommer ou désactiver", onClick: () => setDialog({ kind: "category", category: shownCategory }) }]}
              />
            )}
          </div>
          {shown === "archives" && !searching && (
            <Note className="text-xs">Les versions remplacées et les documents retirés : les conseillers ne les voient plus.</Note>
          )}
          {/* The column filters as buttons on phones (the table's header is hidden there) */}
          {(mixed || withClasses) && (
            <div className="flex flex-wrap gap-2 md:hidden">
              {mixed && (
                <ColumnFilter
                  column="la catégorie"
                  label="Catégorie"
                  options={categoryOptions}
                  kept={filters.categories}
                  onChange={(categories) => setFilters((f) => ({ ...f, categories }))}
                />
              )}
              {withClasses && (
                <ColumnFilter
                  column="la part"
                  label="Part"
                  options={classOptions}
                  kept={filters.shareClasses}
                  onChange={(shareClasses) => setFilters((f) => ({ ...f, shareClasses }))}
                />
              )}
            </div>
          )}

          {list.length === 0 ? (
            <p className="rounded-md border border-dashed px-3 py-6 text-center text-sm text-content-muted">
              {empty}
              {canDeposit && !searching && shown !== "archives" && (shownCategory?.active ?? true) && (
                <span className="mt-1 hidden text-xs md:block">Glissez des fichiers ici pour les déposer.</span>
              )}
            </p>
          ) : (
            <Table caption={title}>
              <THead>
                {sortable("title", "Nom")}
                {mixed && (
                  <Th>
                    <span className="inline-flex items-center gap-1">
                      Catégorie
                      <ColumnFilter
                        column="la catégorie"
                        options={categoryOptions}
                        kept={filters.categories}
                        onChange={(categories) => setFilters((f) => ({ ...f, categories }))}
                      />
                    </span>
                  </Th>
                )}
                {withClasses && (
                  <Th>
                    <span className="inline-flex items-center gap-1">
                      Part
                      <ColumnFilter
                        column="la part"
                        options={classOptions}
                        kept={filters.shareClasses}
                        onChange={(shareClasses) => setFilters((f) => ({ ...f, shareClasses }))}
                      />
                    </span>
                  </Th>
                )}
                {sortable("asOf", "Date", "whitespace-nowrap")}
                <Th className="w-px">
                  <span className="sr-only">Actions</span>
                </Th>
              </THead>
              <TBody>
                {list.map((d) => {
                  const actions = actionsFor(d);
                  return (
                    <Tr key={d.id} onClick={() => open(d)} selected={d.id === selectedId} className={d.archivedAt ? "opacity-70" : ""}>
                      {/* The name takes the room left and goes on several lines: never cut */}
                      <Td main className="md:w-full md:min-w-[14rem]">
                        <span
                          draggable={canOrganise && !d.archivedAt}
                          onDragStart={(e) => {
                            e.dataTransfer.setData(DOCUMENT_TYPE, String(d.id));
                            e.dataTransfer.effectAllowed = "move";
                          }}
                          className={`flex min-w-0 items-start gap-2 ${canOrganise && !d.archivedAt ? "md:cursor-grab md:active:cursor-grabbing" : ""}`}
                        >
                          <IoDocumentTextOutline className="mt-0.5 h-4 w-4 shrink-0 text-content-secondary" aria-hidden />
                          <span className="min-w-0">
                            {/* For the keyboard: its click reaches the row, which opens the document */}
                            <button type="button" className="block max-w-full text-left font-medium [overflow-wrap:anywhere] hover:underline">
                              {d.title}
                            </button>
                            {d.archivedAt && <span className="block text-xs text-content-muted">Archivé le {parisTime(d.archivedAt)}</span>}
                          </span>
                        </span>
                      </Td>
                      {mixed && (
                        <Td label="Catégorie" className="md:min-w-[8rem]">
                          {categoryName(d.categoryId)}
                        </Td>
                      )}
                      {withClasses && (
                        <Td label="Part" className="md:whitespace-nowrap">
                          <span title={classText(d) ?? undefined}>{d.shareClassId === null ? "Toutes" : shareName(d.shareClassId)}</span>
                        </Td>
                      )}
                      <Td label="Date" className="tabular-nums md:whitespace-nowrap">
                        {frenchDay(d.asOf)}
                      </Td>
                      <Td className="justify-end md:whitespace-nowrap" onClick={(e) => e.stopPropagation()}>
                        <span className="inline-flex items-center gap-1">
                          <a
                            href={`/api/documents/${d.documentId}`}
                            download
                            draggable={false}
                            aria-label={`Télécharger ${d.title}`}
                            title="Télécharger"
                            className="inline-flex h-7 w-7 items-center justify-center rounded-md text-content-muted hover:bg-surface-hover hover:text-content"
                          >
                            <IoDownloadOutline className="h-4 w-4" aria-hidden />
                          </a>
                          {actions.length > 0 && <ActionMenu label={`Actions sur ${d.title}`} actions={actions} />}
                        </span>
                      </Td>
                    </Tr>
                  );
                })}
              </TBody>
            </Table>
          )}
        </section>
      </div>

      {dialog?.kind === "deposit" && (
        <DepositDialog
          key={dialog.key}
          fundId={fundId}
          files={dialog.files}
          categoryId={dialog.categoryId}
          categories={activeCategories}
          shareClasses={openShareClasses}
          today={today}
          onClose={() => setDialog(null)}
          onDone={() => void load()}
        />
      )}
      {dialog?.kind === "edit" && (
        <EditDialog
          fundId={fundId}
          document={dialog.document}
          categories={categories}
          shareClasses={shareClasses}
          canDeposit={canDeposit}
          canOrganise={canOrganise}
          onClose={() => setDialog(null)}
          onDone={() => void load()}
        />
      )}
      {dialog?.kind === "replace" && <ReplaceDialog fundId={fundId} document={dialog.document} today={today} onClose={() => setDialog(null)} onDone={() => void load()} />}
      {dialog?.kind === "category" && <CategoryDialog fundId={fundId} category={dialog.category} onClose={() => setDialog(null)} onDone={() => void load()} />}
      <ConfirmDialog
        open={dialog?.kind === "archive"}
        onClose={() => setDialog(null)}
        onConfirm={() => dialog?.kind === "archive" && void archive(dialog.document)}
        busy={busy}
        title="Retirer le document"
        confirmLabel="Retirer"
      >
        <strong>{dialog?.kind === "archive" ? dialog.document.title : ""}</strong> n'est plus visible des conseillers. Il reste dans les archives, que les
        gérants, les administrateurs et les auditeurs consultent.
      </ConfirmDialog>
      <Dialog open={dialog?.kind === "preview"} onClose={() => setDialog(null)} title={dialog?.kind === "preview" ? dialog.document.title : ""} width="xl">
        {dialog?.kind === "preview" && (
          <div className="flex flex-col gap-3">
            {isPreviewable(dialog.document) && (
              <DocumentPreview key={dialog.document.documentId} id={dialog.document.documentId} name={dialog.document.fileName} contentType={dialog.document.contentType} />
            )}
            <p className="text-sm text-content-secondary">
              {categoryName(dialog.document.categoryId)} · {frenchDay(dialog.document.asOf)}
              {classText(dialog.document) ? ` · ${classText(dialog.document)}` : ""} · {documentKind(dialog.document.contentType)} ·{" "}
              {formatSize(dialog.document.size)}
            </p>
            <a href={`/api/documents/${dialog.document.documentId}`} download className={buttonClass({ fullWidth: true })}>
              <IoDownloadOutline className="h-4 w-4" aria-hidden />
              Télécharger
            </a>
          </div>
        )}
      </Dialog>
    </div>
  );
}
