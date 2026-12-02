"use client";
// The conseils the user can see (their own drafts included), 50 per page, newest change first.
// Filtered by the API (the list is paged): what waits for me, a search on the subject or the
// reference, and spreadsheet-like column filters (ColumnFilter) on Statut, Fonds and « Pris en
// charge par ». At first: the conseils under way (every status but closed and draft).
// fundId: the list of one fund (the fund page), without the fund filter and column; the search
// and « À traiter » sit above the list. Without it (the « Conseils » page) they sit in the column
// on the left.
import Link from "next/link";
import { useCallback, useEffect, useState, type ReactNode } from "react";
import { IoSearchOutline } from "react-icons/io5";
import type { MyFund } from "@/entities/fund";
import { fundsLabel, KIND_LABEL, personName, requestLabel, RequestStatusPill, STATUS, type RequestStatus, type RequestSummary } from "@/entities/request";
import { api } from "@/shared/api";
import { errorMessage, parisTime } from "@/shared/lib";
import { useLive } from "@/shared/lib/live";
import { Alert, Button, Card, ColumnFilter, EmptyState, FIELD_CLASS, Loading, SideLayout, StatusPill, Table, TBody, Td, Th, THead, Tr } from "@/shared/ui";

type Assignee = "me" | "other" | "none";
type Filters = { todo: boolean; q: string; status: RequestStatus[] | null; fund: number[] | null; assignee: Assignee[] | null };

const UNDER_WAY: RequestStatus[] = ["new", "in_progress", "waiting_adviser", "closing"];
const STATUS_ORDER: RequestStatus[] = [...UNDER_WAY, "closed", "draft"];
const STATUS_OPTIONS = STATUS_ORDER.map((s) => ({ value: s, label: s === "draft" ? "Mes brouillons" : STATUS[s].label }));
const ASSIGNEE_OPTIONS: { value: Assignee; label: string }[] = [
  { value: "me", label: "Moi" },
  { value: "other", label: "Quelqu'un d'autre" },
  { value: "none", label: "Personne pour l'instant" },
];
const FIRST: Filters = { todo: false, q: "", status: UNDER_WAY, fund: null, assignee: null };
const NONE: Filters = { todo: false, q: "", status: null, fund: null, assignee: null };

// A column's name with its filter, in the table's header
const Filtered = ({ children, filter, className = "" }: { children: ReactNode; filter: ReactNode; className?: string }) => (
  <Th className={className}>
    <span className="inline-flex items-center gap-1">
      {children}
      {filter}
    </span>
  </Th>
);

export function RequestList({ fundId }: { fundId?: number }) {
  const [filters, setFilters] = useState<Filters>(FIRST);
  const [typed, setTyped] = useState(""); // the search as typed; filters.q follows it after a pause
  const [rows, setRows] = useState<RequestSummary[] | null>(null);
  const [more, setMore] = useState(false);
  const [page, setPage] = useState(0);
  const [funds, setFunds] = useState<MyFund[]>([]);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  const load = useCallback(
    async (f: Filters, p: number) => {
      setBusy(true);
      setError("");
      const params = new URLSearchParams();
      if (f.todo) params.set("todo", "1");
      if (f.q) params.set("q", f.q);
      if (f.status) params.set("status", f.status.join(","));
      if (fundId) params.set("fund", String(fundId));
      else if (f.fund) params.set("fund", f.fund.join(","));
      if (f.assignee) params.set("assignee", f.assignee.join(","));
      if (p) params.set("page", String(p));
      // A filter with every box unticked keeps nothing: no need to ask
      const nothing: { ok: true; data: { rows: RequestSummary[]; more: boolean } } = { ok: true, data: { rows: [], more: false } };
      const result =
        f.status?.length === 0 || f.fund?.length === 0 || f.assignee?.length === 0 ? nothing : await api<{ rows: RequestSummary[]; more: boolean }>(`/requests?${params}`);
      setBusy(false);
      if (!result.ok) return setError(errorMessage(result.error));
      setRows((previous) => (p ? [...(previous ?? []), ...result.data.rows] : result.data.rows));
      setMore(result.data.more);
      setPage(p);
    },
    [fundId],
  );

  useEffect(() => void load(filters, 0), [load, filters]);
  // A request created, answered or closed on one of the user's funds: the list follows
  useLive("request", () => void load(filters, 0));
  useEffect(() => {
    if (!fundId) void api<MyFund[]>("/funds").then((r) => r.ok && setFunds(r.data));
  }, [fundId]);
  // The search is sent a moment after typing stops
  useEffect(() => {
    const timer = setTimeout(() => setFilters((f) => (f.q === typed.trim() ? f : { ...f, q: typed.trim() })), 300);
    return () => clearTimeout(timer);
  }, [typed]);

  const set = (change: Partial<Filters>) => setFilters((f) => ({ ...f, ...change }));
  const filtering = filters.status !== null || filters.fund !== null || filters.assignee !== null || filters.todo || filters.q !== "";
  const clear = () => {
    setTyped("");
    setFilters(NONE);
  };

  const todo = (
    <label className="flex min-h-10 cursor-pointer items-center gap-2 rounded-md border bg-surface px-3 text-sm sm:min-h-[34px]">
      <input type="checkbox" checked={filters.todo} onChange={(e) => set({ todo: e.target.checked })} className="accent-[#3ea0d9]" />
      À traiter par moi
    </label>
  );
  const search = (
    <label className="relative min-w-0">
      <span className="sr-only">Rechercher un conseil</span>
      <IoSearchOutline className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-content-muted" aria-hidden />
      <input
        type="search"
        value={typed}
        onChange={(e) => setTyped(e.target.value)}
        placeholder="Objet ou référence…"
        maxLength={100}
        autoComplete="off"
        className={`${FIELD_CLASS} pl-9`}
      />
    </label>
  );
  // The same filters as the columns', as buttons above the list on phones (the header is hidden there)
  const fundFilter = !fundId && funds.length > 1 && (
    <ColumnFilter column="le fonds" label="Fonds" options={funds.map((f) => ({ value: f.id, label: f.name }))} kept={filters.fund} onChange={(fund) => set({ fund })} />
  );
  const phoneFilters = (
    <div className="flex flex-wrap gap-2 md:hidden">
      <ColumnFilter column="le statut" label="Statut" options={STATUS_OPTIONS} kept={filters.status} onChange={(status) => set({ status })} />
      {fundFilter}
      <ColumnFilter column="la prise en charge" label="Prise en charge" options={ASSIGNEE_OPTIONS} kept={filters.assignee} onChange={(assignee) => set({ assignee })} />
    </div>
  );
  const clearButton = filtering && (
    <button type="button" onClick={clear} className="self-start text-xs text-bleu-atlantis hover:underline">
      Effacer les filtres (tous les conseils)
    </button>
  );

  const list = (
    <>
      <Alert>{error}</Alert>
      {phoneFilters}

      {!rows ? (
        <Loading />
      ) : (
        <Table caption="Conseils">
          <THead>
            <Th>Conseil</Th>
            {!fundId && (
              <Filtered
                filter={
                  funds.length > 1 && (
                    <ColumnFilter
                      column="le fonds"
                      options={funds.map((f) => ({ value: f.id, label: f.name }))}
                      kept={filters.fund}
                      onChange={(fund) => set({ fund })}
                    />
                  )
                }
              >
                Fonds
              </Filtered>
            )}
            <Filtered filter={<ColumnFilter column="le statut" options={STATUS_OPTIONS} kept={filters.status} onChange={(status) => set({ status })} />}>
              Statut
            </Filtered>
            <Filtered
              filter={<ColumnFilter column="la prise en charge" options={ASSIGNEE_OPTIONS} kept={filters.assignee} onChange={(assignee) => set({ assignee })} />}
            >
              Pris en charge par
            </Filtered>
            <Th className="text-right">Mise à jour</Th>
          </THead>
          <TBody>
            {rows.map((r) => (
              <Tr key={r.id} className="relative">
                <Td main>
                  <div className="min-w-0">
                    {/* The whole card or row is clickable: the link covers it */}
                    <Link href={`/conseils/${r.id}`} className="font-medium after:absolute after:inset-0 hover:text-bleu-atlantis">
                      {r.subject || "Sans objet"}
                    </Link>
                    <div className="flex flex-wrap items-center gap-x-1.5 text-xs text-content-secondary">
                      <span className="font-mono">{requestLabel(r)}</span>
                      <span>· {r.kind ? `${KIND_LABEL[r.kind]} · ` : ""}par {personName(r.author)}</span>
                      {r.urgency === "high" && <StatusPill tone="error">Urgent</StatusPill>}
                    </div>
                  </div>
                </Td>
                {!fundId && <Td label="Fonds">{fundsLabel(r)}</Td>}
                <Td label="Statut">
                  <RequestStatusPill status={r.status} />
                </Td>
                <Td label="Pris en charge par" className="text-content-secondary">
                  {r.assignee ? personName(r.assignee) : "—"}
                </Td>
                <Td label="Mise à jour" className="text-content-secondary md:text-right">
                  <span className="whitespace-nowrap font-mono text-xs tabular-nums">{parisTime(r.updatedAt)}</span>
                </Td>
              </Tr>
            ))}
          </TBody>
        </Table>
      )}
      {rows?.length === 0 && <EmptyState>{filters.todo ? "Rien ne vous attend pour l'instant." : "Aucun conseil pour ces filtres."}</EmptyState>}

      {more && rows && (
        <Button variant="outlined" busy={busy} onClick={() => void load(filters, page + 1)} className="self-center">
          Conseils plus anciens
        </Button>
      )}
    </>
  );

  if (!fundId)
    return (
      <SideLayout
        sideLabel="Filtres"
        side={
          <Card title="Filtres" rail>
            {search}
            {todo}
            <p className="text-xs text-content-muted">Statut, fonds, prise en charge : l'entonnoir en tête de chaque colonne.</p>
            {clearButton}
          </Card>
        }
      >
        {list}
      </SideLayout>
    );

  // A fund's page: the search and « À traiter » on one line above the list from sm up, stacked on phones
  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-col gap-3 sm:flex-row sm:flex-wrap sm:items-center">
        <div className="sm:w-72">{search}</div>
        {todo}
        {clearButton}
      </div>
      {list}
    </div>
  );
}
