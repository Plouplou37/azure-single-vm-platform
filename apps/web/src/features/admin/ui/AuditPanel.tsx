"use client";
// The audit trail: who did what, when, from where, newest first, 100 per page. Filtered by the API
// (the trail is paged): the period in the column on the left, with the CSV export of what is
// filtered (for compliance); spreadsheet-like column filters (ColumnFilter) on Qui, Action,
// Résultat and Fonds, as buttons above the list on phones (the table's header is hidden there).
// Each filter applies at once.
import { useCallback, useEffect, useState, type ReactNode } from "react";
import { IoDownloadOutline } from "react-icons/io5";
import { ACTION_GROUPS, actionLabel, describeDetail, OUTCOME, ROLE_LABEL, type Outcome } from "@/entities/audit";
import { api } from "@/shared/api";
import { errorMessage, parisStamp } from "@/shared/lib";
import { Alert, Button, ButtonLink, Card, ColumnFilter, EmptyState, Loading, SideLayout, StatusPill, Table, TBody, Td, TextField, Th, THead, Tr } from "@/shared/ui";

type Row = {
  id: number;
  createdAt: string;
  userId: number | null;
  userEmail: string | null;
  userRole: string | null;
  action: string;
  outcome: Outcome;
  objectType: string | null;
  objectId: number | null;
  fundId: number | null;
  detail: unknown;
  ip: string | null;
};
// Each list: the values kept (null: all of them)
type Filters = { user: number[] | null; fund: number[] | null; action: string[] | null; outcome: Outcome[] | null; from: string; to: string };
const NO_FILTER: Filters = { user: null, fund: null, action: null, outcome: null, from: "", to: "" };

const query = (f: Filters, before?: number) => {
  const params = new URLSearchParams();
  for (const key of ["user", "fund", "action", "outcome"] as const) {
    const kept = f[key];
    if (kept) params.set(key, kept.join(","));
  }
  if (f.from) params.set("from", f.from);
  if (f.to) params.set("to", f.to);
  if (before) params.set("before", String(before));
  return params.toString();
};

// A filter with every box unticked keeps nothing
const keepsNothing = (f: Filters) => [f.user, f.fund, f.action, f.outcome].some((kept) => kept?.length === 0);

const OUTCOME_OPTIONS = (Object.entries(OUTCOME) as [Outcome, { label: string }][]).map(([value, { label }]) => ({ value, label }));
const ACTION_OPTIONS = ACTION_GROUPS.map(([prefix, label]) => ({ value: prefix, label }));

// A column's name with its filter, in the table's header
const Filtered = ({ children, filter, className = "" }: { children: ReactNode; filter: ReactNode; className?: string }) => (
  <Th className={className}>
    <span className="inline-flex items-center gap-1">
      {children}
      {filter}
    </span>
  </Th>
);

export function AuditPanel() {
  const [filters, setFilters] = useState<Filters>(NO_FILTER);
  const [rows, setRows] = useState<Row[] | null>(null);
  const [more, setMore] = useState(false);
  const [accounts, setAccounts] = useState<{ id: number; email: string }[]>([]);
  const [funds, setFunds] = useState<{ id: number; name: string }[]>([]);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  // before: the oldest id shown, to add the next page; none: start again
  const load = useCallback(async (f: Filters, before?: number) => {
    if (keepsNothing(f)) {
      setRows([]);
      setMore(false);
      return;
    }
    setBusy(true);
    setError("");
    const result = await api<{ rows: Row[]; more: boolean }>(`/admin/audit?${query(f, before)}`);
    setBusy(false);
    if (!result.ok) return setError(errorMessage(result.error));
    setRows((previous) => (before ? [...(previous ?? []), ...result.data.rows] : result.data.rows));
    setMore(result.data.more);
  }, []);

  useEffect(() => void load(filters), [load, filters]);
  useEffect(() => {
    void api<{ id: number; email: string }[]>("/admin/users").then((r) => r.ok && setAccounts(r.data));
    void api<{ id: number; name: string }[]>("/admin/funds").then((r) => r.ok && setFunds(r.data));
  }, []);

  const set = (change: Partial<Filters>) => setFilters((f) => ({ ...f, ...change }));
  const filtering = JSON.stringify(filters) !== JSON.stringify(NO_FILTER);
  const fundName = (id: number | null) => (id === null ? "" : (funds.find((f) => f.id === id)?.name ?? `fonds ${id}`));

  const accountOptions = [...accounts].sort((a, b) => a.email.localeCompare(b.email)).map((a) => ({ value: a.id, label: a.email }));
  const fundOptions = [...funds].sort((a, b) => a.name.localeCompare(b.name, "fr")).map((f) => ({ value: f.id, label: f.name }));
  const filter = {
    user: (label?: string) => <ColumnFilter column="la personne" label={label} options={accountOptions} kept={filters.user} onChange={(user) => set({ user })} />,
    action: (label?: string) => <ColumnFilter column="l'action" label={label} options={ACTION_OPTIONS} kept={filters.action} onChange={(action) => set({ action })} />,
    outcome: (label?: string) => <ColumnFilter column="le résultat" label={label} options={OUTCOME_OPTIONS} kept={filters.outcome} onChange={(outcome) => set({ outcome })} />,
    fund: (label?: string) => <ColumnFilter column="le fonds" label={label} options={fundOptions} kept={filters.fund} onChange={(fund) => set({ fund })} />,
  };

  return (
    <SideLayout
      sideLabel="Période et export"
      side={
        <Card title="Période" rail>
          <div className="grid grid-cols-2 gap-4">
            <TextField label="Du" type="date" required={false} value={filters.from} onChange={(e) => set({ from: e.target.value })} />
            <TextField label="Au" type="date" required={false} value={filters.to} onChange={(e) => set({ to: e.target.value })} />
          </div>
          <p className="text-xs text-content-muted">Qui, action, résultat, fonds : l'entonnoir en tête de chaque colonne.</p>
          {filtering && (
            <button type="button" onClick={() => setFilters(NO_FILTER)} className="self-start text-xs text-bleu-atlantis hover:underline">
              Effacer les filtres
            </button>
          )}
          <Alert>{error}</Alert>
          <ButtonLink href={`/api/admin/audit.csv?${query(filters)}`} size="sm" variant="outlined" icon={<IoDownloadOutline className="h-4 w-4" />}>
            Exporter en CSV (avec ces filtres)
          </ButtonLink>
        </Card>
      }
    >
      <div className="flex flex-wrap gap-2 md:hidden">
        {filter.user("Qui")}
        {filter.action("Action")}
        {filter.outcome("Résultat")}
        {filter.fund("Fonds")}
      </div>
      {!rows ? (
        <Loading />
      ) : (
        <Table caption="Journal d'audit">
          <THead>
            <Th>Date</Th>
            <Filtered filter={filter.user()}>Qui</Filtered>
            <Filtered filter={filter.action()}>Action</Filtered>
            <Filtered filter={filter.outcome()}>Résultat</Filtered>
            <Filtered filter={filter.fund()}>Fonds</Filtered>
            <Th>Détail</Th>
            <Th>IP</Th>
          </THead>
          <TBody>
            {rows.map((row) => (
              <Tr key={row.id}>
                <Td main>
                  <div className="min-w-0 md:hidden">
                    <div className="flex flex-wrap items-center gap-2 font-medium">
                      {actionLabel(row.action)}
                      {row.outcome !== "ok" && <StatusPill tone={OUTCOME[row.outcome].tone}>{OUTCOME[row.outcome].label}</StatusPill>}
                    </div>
                    <div className="font-mono text-xs tabular-nums text-content-secondary">{parisStamp(row.createdAt)}</div>
                  </div>
                  <span className="hidden whitespace-nowrap font-mono text-xs tabular-nums text-content-secondary md:inline">{parisStamp(row.createdAt)}</span>
                </Td>
                {/* One line from md up: the e-mail, then the role */}
                <Td label="Qui" className="max-md:break-all md:whitespace-nowrap">
                  <span className="text-right md:text-left">
                    {row.userEmail ?? <span className="text-content-muted">inconnu</span>}
                    {row.userRole && ROLE_LABEL[row.userRole] && (
                      <span className="block text-xs text-content-secondary md:ml-2 md:inline">{ROLE_LABEL[row.userRole]}</span>
                    )}
                  </span>
                </Td>
                <Td className="hidden whitespace-nowrap md:table-cell">{actionLabel(row.action)}</Td>
                <Td className="hidden whitespace-nowrap md:table-cell">
                  {row.outcome === "ok" ? (
                    <span className="text-xs text-content-muted">{OUTCOME.ok.label}</span>
                  ) : (
                    <StatusPill tone={OUTCOME[row.outcome].tone}>{OUTCOME[row.outcome].label}</StatusPill>
                  )}
                </Td>
                <Td label="Fonds" className={`text-content-secondary md:whitespace-nowrap ${row.fundId === null ? "max-md:!hidden" : ""}`}>
                  {row.fundId === null ? <span className="hidden text-content-muted md:inline">—</span> : fundName(row.fundId)}
                </Td>
                <Td label="Détail" className={`text-xs text-content-secondary md:max-w-md [overflow-wrap:anywhere] ${describeDetail(row.detail) ? "" : "max-md:!hidden"}`}>
                  <span className="min-w-0 text-right md:text-left">{describeDetail(row.detail)}</span>
                </Td>
                <Td label="IP" className="whitespace-nowrap text-content-secondary">
                  <span className="font-mono text-xs">{row.ip}</span>
                </Td>
              </Tr>
            ))}
          </TBody>
        </Table>
      )}
      {rows?.length === 0 && <EmptyState>Aucune entrée pour ces filtres.</EmptyState>}

      {more && rows && rows.length > 0 && (
        <Button variant="outlined" busy={busy} onClick={() => void load(filters, rows[rows.length - 1]!.id)} className="self-center">
          Entrées plus anciennes
        </Button>
      )}
    </SideLayout>
  );
}
