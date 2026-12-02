"use client";
// Every account in a list, to scan them all at once (types, statuses, last sign-in): the map of
// access shows the same accounts by organisation. Searched by name, e-mail or organisation, and
// filtered on Type, Organisation, Statut and Peut publier as in a spreadsheet (ColumnFilter): the
// whole list is loaded. Create one in the column on the left; a click opens its sheet there
// (AccountSheet), the same as in the map. Auditors see the list and the sheets only.
import { useCallback, useEffect, useState, type ReactNode } from "react";
import { IoSearchOutline } from "react-icons/io5";
import { type Organisation } from "@/entities/organisation";
import { ACCOUNT_STATUS, ROLE_LABEL, roleBadge, type AccountStatus } from "@/entities/user";
import { api } from "@/shared/api";
import { errorMessage, parisTime } from "@/shared/lib";
import {
  Alert,
  Card,
  ColumnFilter,
  EmptyState,
  FIELD_CLASS,
  Loading,
  RowButton,
  SheetSplit,
  StatusPill,
  Table,
  TBody,
  Td,
  Th,
  THead,
  Tr,
  type FilterOption,
  type Sheet,
} from "@/shared/ui";
import type { Account } from "../model/types";
import { AccountSheet } from "./AccountSheet";
import { NewAccountForm } from "./CreateDialog";

type Role = keyof typeof ROLE_LABEL;
const roleOf = (a: Account): Role => (a.isAdmin ? "admin" : a.isAuditor ? "auditor" : "user");
// The values each column filter keeps; null: all of them
type Filters = { role: Role[] | null; organisation: (number | null)[] | null; status: AccountStatus[] | null; publish: ("yes" | "no")[] | null };
const NO_FILTERS: Filters = { role: null, organisation: null, status: null, publish: null };
// Accents and case ignored, as the other searches
const fold = (text: string) => text.normalize("NFD").replace(/\p{Diacritic}/gu, "").toLowerCase();

// A column's name with its filter, in the table's header
const Filtered = ({ children, filter }: { children: ReactNode; filter: ReactNode }) => (
  <Th>
    <span className="inline-flex items-center gap-1">
      {children}
      {filter}
    </span>
  </Th>
);

export function AccountsPanel({ meId, readOnly }: { meId: number; readOnly: boolean }) {
  const [accounts, setAccounts] = useState<Account[] | null>(null);
  const [organisations, setOrganisations] = useState<Organisation[]>([]);
  const [error, setError] = useState("");
  const [selectedId, setSelectedId] = useState<number | null>(null); // the account whose sheet is open
  const [query, setQuery] = useState("");
  const [filters, setFilters] = useState<Filters>(NO_FILTERS);

  const load = useCallback(async () => {
    const [users, orgs] = await Promise.all([api<Account[]>("/admin/users"), api<Organisation[]>("/admin/organisations")]);
    if (users.ok) setAccounts(users.data);
    else setError(errorMessage(users.error));
    if (orgs.ok) setOrganisations(orgs.data);
  }, []);
  useEffect(() => void load(), [load]);

  const organisationName = (id: number | null) => organisations.find((o) => o.id === id)?.name ?? "—";
  const selected = accounts?.find((a) => a.id === selectedId) ?? null;

  // The search first, then each column's filter; each filter offers the values found after the search
  const words = fold(query.trim());
  const searched = (accounts ?? []).filter((a) => !words || fold(`${a.name} ${a.email} ${organisationName(a.organisationId)}`).includes(words));
  const publishOf = (a: Account) => (a.canPublish ? "yes" : "no");
  const shown = searched.filter(
    (a) =>
      (filters.role === null || filters.role.includes(roleOf(a))) &&
      (filters.organisation === null || filters.organisation.includes(a.organisationId)) &&
      (filters.status === null || filters.status.includes(a.status)) &&
      (filters.publish === null || filters.publish.includes(publishOf(a))),
  );
  const filtering = Object.values(filters).some((f) => f !== null);
  function optionsOf<T extends string | number | null>(valueOf: (a: Account) => T, labelOf: (v: T) => string, order: T[]): FilterOption<T>[] {
    return order.map((value) => ({ value, label: labelOf(value), count: searched.filter((a) => valueOf(a) === value).length })).filter((o) => o.count > 0);
  }
  const orgIds = [...organisations].sort((a, b) => a.name.localeCompare(b.name, "fr")).map((o) => o.id);

  const sheet: Sheet = selected && {
    title: selected.name || selected.email,
    onClose: () => setSelectedId(null),
    body: <AccountSheet key={selected.id} account={selected} organisations={organisations} meId={meId} readOnly={readOnly} onChanged={() => void load()} />,
  };

  // Each column's filter: in the table's header, or as a button above the list on phones (label)
  const filter = {
    role: (label?: string) => (
      <ColumnFilter
        column="le type"
        label={label}
        options={optionsOf<Role>(roleOf, (r) => ROLE_LABEL[r], ["user", "admin", "auditor"])}
        kept={filters.role}
        onChange={(role) => setFilters((f) => ({ ...f, role }))}
      />
    ),
    organisation: (label?: string) => (
      <ColumnFilter
        column="l'organisation"
        label={label}
        options={optionsOf<number | null>((a) => a.organisationId, (id) => (id === null ? "Aucune" : organisationName(id)), [...orgIds, null])}
        kept={filters.organisation}
        onChange={(organisation) => setFilters((f) => ({ ...f, organisation }))}
      />
    ),
    status: (label?: string) => (
      <ColumnFilter
        column="le statut"
        label={label}
        options={optionsOf<AccountStatus>((a) => a.status, (s) => ACCOUNT_STATUS[s].label, ["active", "pending", "locked", "deactivated"])}
        kept={filters.status}
        onChange={(status) => setFilters((f) => ({ ...f, status }))}
      />
    ),
    publish: (label?: string) => (
      <ColumnFilter
        column="« Peut publier »"
        label={label}
        options={optionsOf<"yes" | "no">(publishOf, (v) => (v === "yes" ? "Oui" : "Non"), ["yes", "no"])}
        kept={filters.publish}
        onChange={(publish) => setFilters((f) => ({ ...f, publish }))}
      />
    ),
  };

  const side = !readOnly && (
    <Card title="Nouveau compte" rail>
      <NewAccountForm organisations={organisations} onCreated={() => void load()} />
    </Card>
  );

  return (
    <SheetSplit side={side || undefined} sheet={sheet}>
      {!accounts ? (
        error ? <Alert>{error}</Alert> : <Loading />
      ) : accounts.length === 0 ? (
        <EmptyState>Aucun compte.</EmptyState>
      ) : (
        <>
          <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
            <label className="relative min-w-0 sm:w-80">
              <span className="sr-only">Rechercher un compte</span>
              <IoSearchOutline className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-content-muted" aria-hidden />
              <input
                type="search"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Nom, e-mail ou organisation…"
                autoComplete="off"
                className={`${FIELD_CLASS} pl-9`}
              />
            </label>
            <span className="flex items-center gap-3 text-xs text-content-muted">
              <span className="tabular-nums">
                {shown.length} compte{shown.length > 1 ? "s" : ""}
              </span>
              {filtering && (
                <button type="button" onClick={() => setFilters(NO_FILTERS)} className="text-bleu-atlantis hover:underline">
                  Effacer les filtres
                </button>
              )}
            </span>
          </div>
          <div className="flex flex-wrap gap-2 md:hidden">
            {filter.role("Type")}
            {filter.organisation("Organisation")}
            {filter.status("Statut")}
            {filter.publish("Peut publier")}
          </div>
          <Table caption="Comptes">
            <THead>
              <Th>Nom</Th>
              <Th>E-mail</Th>
              <Filtered filter={filter.role()}>Type</Filtered>
              <Filtered filter={filter.organisation()}>Organisation</Filtered>
              <Filtered filter={filter.status()}>Statut</Filtered>
              <Filtered filter={filter.publish()}>Peut publier</Filtered>
              <Th>Dernière connexion</Th>
            </THead>
            <TBody>
              {shown.map((account) => (
                <Tr key={account.id} onClick={() => setSelectedId(account.id)} selected={account.id === selectedId} className="md:whitespace-nowrap">
                  <Td main>
                    <span className="flex min-w-0 items-baseline gap-1.5">
                      <RowButton onClick={() => setSelectedId(account.id)}>{account.name || account.email}</RowButton>
                      {account.id === meId && <span className="shrink-0 text-xs text-content-muted">(vous)</span>}
                    </span>
                  </Td>
                  <Td label="E-mail" className="text-content-secondary">
                    <span className="truncate md:block md:max-w-64">{account.email}</span>
                  </Td>
                  <Td label="Type">{roleBadge(account) ?? ROLE_LABEL.user}</Td>
                  <Td label="Organisation">
                    <span className={`truncate md:block md:max-w-56 ${account.organisationId === null ? "text-content-muted" : ""}`}>
                      {organisationName(account.organisationId)}
                    </span>
                  </Td>
                  <Td label="Statut">
                    <StatusPill tone={ACCOUNT_STATUS[account.status].tone}>{ACCOUNT_STATUS[account.status].label}</StatusPill>
                  </Td>
                  <Td label="Peut publier" className={account.canPublish ? "" : "text-content-muted"}>
                    {account.canPublish ? "Oui" : "Non"}
                  </Td>
                  <Td label="Dernière connexion" className="text-content-secondary">
                    <span className="font-mono text-xs tabular-nums">{parisTime(account.lastLoginAt)}</span>
                  </Td>
                </Tr>
              ))}
            </TBody>
          </Table>
          {shown.length === 0 && <EmptyState>Aucun compte pour cette recherche ou ces filtres.</EmptyState>}
        </>
      )}
    </SheetSplit>
  );
}
