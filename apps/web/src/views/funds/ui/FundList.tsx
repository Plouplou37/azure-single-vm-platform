"use client";
// The funds of the « Fonds » page, as the official documents' explorer: the ranges on the left
// (« Toutes » first), with under them the sheet of the range chosen (the user's role, its lead
// managers: the range's, the same for each of its funds); on the right its funds, searched by name,
// those with open conseils only if asked, sorted by a column. With « Toutes », grouped by range.
// Filtered here: the page already has them all.
import Link from "next/link";
import { Fragment, useState, type ReactNode } from "react";
import { IoAdd, IoChevronDown, IoChevronUp, IoFileTrayFullOutline, IoFolderOpenOutline, IoFolderOutline, IoSearchOutline } from "react-icons/io5";
import { FundRolePill, groupByRange, LEVEL_LABEL, personName, type MyFund, type RangeGroup } from "@/entities/fund";
import { parisTime } from "@/shared/lib";
import { ButtonLink, Card, EmptyState, FIELD_CLASS, SideLayout, StatusPill, Table, TBody, Td, Th, THead, Tr } from "@/shared/ui";

// Accents and case ignored, as the search
const fold = (text: string) => text.normalize("NFD").replace(/\p{Diacritic}/gu, "").toLowerCase();

type Chosen = "all" | number | null; // « Toutes », a range, or the funds without a range
type SortKey = "name" | "activity";

const groupKey = (g: RangeGroup): Chosen => g.range?.id ?? null;
const groupName = (g: RangeGroup) => g.range?.name ?? "Sans gamme";

function RangeButton({ icon, name, count, current, onClick }: { icon: ReactNode; name: string; count: number; current: boolean; onClick: () => void }) {
  return (
    <button
      type="button"
      aria-current={current ? "true" : undefined}
      onClick={onClick}
      className={`flex w-full min-w-0 items-center gap-2 rounded-md px-2.5 py-1.5 text-left text-sm transition-colors ${
        current ? "bg-bleu-atlantis/10 font-medium text-bleu-atlantis" : "hover:bg-surface-hover"
      }`}
    >
      <span className="shrink-0" aria-hidden>
        {icon}
      </span>
      <span className="min-w-0 flex-1 truncate">{name}</span>
      <span className="shrink-0 text-xs tabular-nums text-content-muted">{count}</span>
    </button>
  );
}

// The range chosen: what is the range's and not each fund's
function RangeSheet({ group }: { group: RangeGroup }) {
  const canAsk = group.side === "adviser" && group.level === "contributor" && group.funds.some((f) => f.active);
  return (
    <Card title={groupName(group)} rail>
      {group.range ? (
        <dl className="flex flex-col gap-3 text-sm">
          <div className="flex flex-col gap-1">
            <dt className="text-xs text-content-muted">Votre rôle</dt>
            <dd className="flex flex-wrap items-center gap-2">
              <FundRolePill fund={group} />
              {group.level && <span className="text-content-secondary">{LEVEL_LABEL[group.level]}</span>}
            </dd>
          </div>
          <div className="flex flex-col gap-1">
            <dt className="text-xs text-content-muted">Gérants principaux</dt>
            <dd>
              {group.leadManagers.length ? (
                <ul>
                  {group.leadManagers.map((p) => (
                    <li key={p.id}>{personName(p)}</li>
                  ))}
                </ul>
              ) : (
                <span className="text-content-muted">Aucun pour l'instant</span>
              )}
            </dd>
          </div>
          <div className="flex items-baseline justify-between gap-2">
            <dt className="text-xs text-content-muted">Fonds</dt>
            <dd className="tabular-nums">{group.funds.length}</dd>
          </div>
        </dl>
      ) : (
        <p className="text-sm text-content-secondary">Des fonds rattachés à aucune gamme : un administrateur les range dans une gamme.</p>
      )}
      {canAsk && (
        <ButtonLink href="/conseils/nouvelle" size="sm" icon={<IoAdd className="h-4 w-4" />}>
          Nouveau conseil
        </ButtonLink>
      )}
    </Card>
  );
}

export function FundList({ funds }: { funds: MyFund[] }) {
  const [chosen, setChosen] = useState<Chosen>("all");
  const [name, setName] = useState("");
  const [open, setOpen] = useState(false);
  const [sort, setSort] = useState<{ key: SortKey; descending: boolean }>({ key: "name", descending: false });

  const groups = groupByRange(funds);
  // A range gone since (none of its funds any more): back to « Toutes »
  const current = chosen === "all" || !groups.some((g) => groupKey(g) === chosen) ? "all" : chosen;
  const chosenGroup = current === "all" ? null : groups.find((g) => groupKey(g) === current)!;

  const keep = (f: MyFund) => fold(f.name).includes(fold(name.trim())) && (!open || f.openRequests > 0);
  const order = (a: MyFund, b: MyFund) => {
    const by =
      sort.key === "name"
        ? a.name.localeCompare(b.name, "fr")
        : // no activity yet: always last
          a.lastActivityAt === b.lastActivityAt
          ? 0
          : a.lastActivityAt === null
            ? 1
            : b.lastActivityAt === null
              ? -1
              : (sort.descending ? -1 : 1) * a.lastActivityAt.localeCompare(b.lastActivityAt);
    return sort.key === "name" && sort.descending ? -by : by;
  };
  const shown = (chosenGroup ? [chosenGroup] : groups)
    .map((g) => ({ group: g, funds: g.funds.filter(keep).sort(order) }))
    .filter((g) => g.funds.length > 0);
  const grouped = chosenGroup === null && groups.length > 1; // « Toutes »: one heading per range

  const sortable = (key: SortKey, label: string, className = "") => {
    const active = sort.key === key;
    return (
      <Th className={className} aria-sort={active ? (sort.descending ? "descending" : "ascending") : "none"}>
        <button
          type="button"
          onClick={() => setSort((s) => (s.key === key ? { key, descending: !s.descending } : { key, descending: key === "activity" }))}
          className="inline-flex items-center gap-1 uppercase tracking-[0.08em] hover:underline"
        >
          {label}
          {active && (sort.descending ? <IoChevronDown className="h-3 w-3" aria-hidden /> : <IoChevronUp className="h-3 w-3" aria-hidden />)}
        </button>
      </Th>
    );
  };

  return (
    <SideLayout
      sideLabel="Gammes"
      side={
        <>
          <Card title="Gammes" rail>
            <nav aria-label="Gammes" className="-mx-1 flex flex-col gap-0.5">
              <RangeButton
                icon={<IoFileTrayFullOutline className="h-4 w-4" />}
                name="Toutes"
                count={funds.length}
                current={current === "all"}
                onClick={() => setChosen("all")}
              />
              {groups.map((g) => (
                <RangeButton
                  key={String(groupKey(g))}
                  icon={current === groupKey(g) ? <IoFolderOpenOutline className="h-4 w-4" /> : <IoFolderOutline className="h-4 w-4" />}
                  name={groupName(g)}
                  count={g.funds.length}
                  current={current === groupKey(g)}
                  onClick={() => setChosen(groupKey(g))}
                />
              ))}
            </nav>
          </Card>
          {chosenGroup && <RangeSheet group={chosenGroup} />}
        </>
      }
    >
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <label className="relative min-w-0 sm:w-80">
          <span className="sr-only">Rechercher un fonds</span>
          <IoSearchOutline className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-content-muted" aria-hidden />
          <input
            type="search"
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="Rechercher un fonds…"
            maxLength={100}
            autoComplete="off"
            className={`${FIELD_CLASS} pl-9`}
          />
        </label>
        <label className="inline-flex cursor-pointer items-center gap-2 text-sm">
          <input type="checkbox" checked={open} onChange={(e) => setOpen(e.target.checked)} className="h-4 w-4 accent-bleu-atlantis" />
          Avec des conseils ouverts
        </label>
      </div>

      {shown.length === 0 ? (
        <EmptyState>Aucun fonds pour ces filtres.</EmptyState>
      ) : (
        <Table caption={chosenGroup ? `Fonds de ${groupName(chosenGroup)}` : "Fonds"}>
          <THead>
            {sortable("name", "Fonds")}
            <Th className="text-right">Conseils ouverts</Th>
            {sortable("activity", "Dernière activité", "text-right")}
          </THead>
          <TBody>
            {shown.map(({ group, funds: list }) => (
              <Fragment key={String(groupKey(group))}>
                {grouped && (
                  <tr className="block md:table-row">
                    <td
                      colSpan={3}
                      className="block px-1 pt-2 text-xs font-medium uppercase tracking-[0.08em] text-content-secondary md:table-cell md:border-b md:bg-surface-bg md:px-3 md:py-1.5"
                    >
                      {groupName(group)} · {list.length} fonds
                    </td>
                  </tr>
                )}
                {list.map((fund) => (
                  <Tr key={fund.id} className="relative md:whitespace-nowrap">
                    <Td main>
                      <div className={`flex min-w-0 items-center gap-2 ${grouped ? "md:pl-4" : ""}`}>
                        {/* The whole card or row is clickable: the link covers it */}
                        <Link href={`/fonds/${fund.id}`} className="truncate font-medium after:absolute after:inset-0 hover:text-bleu-atlantis">
                          {fund.name}
                        </Link>
                        {!fund.active && <StatusPill tone="neutral">Désactivé</StatusPill>}
                      </div>
                    </Td>
                    <Td label="Conseils ouverts" className="tabular-nums md:text-right">
                      {fund.openRequests}
                    </Td>
                    <Td label="Dernière activité" className="text-content-secondary md:text-right">
                      <span className="font-mono text-xs tabular-nums">{parisTime(fund.lastActivityAt, "—")}</span>
                    </Td>
                  </Tr>
                ))}
              </Fragment>
            ))}
          </TBody>
        </Table>
      )}
    </SideLayout>
  );
}
