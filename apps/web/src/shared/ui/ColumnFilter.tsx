"use client";
// A column's filter in a data table (Table), as in a spreadsheet: the funnel in its header (Th)
// opens the column's values, each with a box to tick (and, when the list knows it, how many rows
// have it). Every box ticked: no filter (null). The funnel is filled while the column filters
// something. A long list of values gets a search box. A list held whole by the browser filters its
// rows itself; a list paged by the API sends the values kept in its request (no counts then).
import { Popover, PopoverButton, PopoverPanel } from "@headlessui/react";
import { useState } from "react";
import { IoFunnel, IoFunnelOutline } from "react-icons/io5";

export type FilterOption<T> = { value: T; label: string; count?: number };

const SEARCH_FROM = 9; // values from which a search box helps

// Accents and case ignored
const fold = (text: string) => text.normalize("NFD").replace(/\p{Diacritic}/gu, "").toLowerCase();

export function ColumnFilter<T extends string | number | null>({
  column,
  options,
  kept,
  onChange,
  label,
}: {
  column: string; // its name, for the screen reader
  options: FilterOption<T>[];
  kept: T[] | null; // null: every value
  onChange: (kept: T[] | null) => void;
  // A button with this text, on the page's background (phones: the table's header is hidden there);
  // without it, the funnel alone, in the table's dark header
  label?: string;
}) {
  const [search, setSearch] = useState("");
  const active = kept !== null;
  const isKept = (value: T) => kept === null || kept.includes(value);
  const toggle = (value: T) => {
    const next = isKept(value) ? options.map((o) => o.value).filter((v) => v !== value && isKept(v)) : [...(kept ?? []), value];
    onChange(next.length === options.length ? null : next);
  };
  const shown = search ? options.filter((o) => fold(o.label).includes(fold(search.trim()))) : options;
  return (
    <Popover className="inline-flex">
      <PopoverButton
        aria-label={label ? undefined : active ? `Filtre sur ${column} (actif)` : `Filtrer sur ${column}`}
        title={active ? "Filtre actif" : "Filtrer"}
        className={
          label
            ? `inline-flex min-h-10 items-center gap-1.5 rounded-md border bg-surface px-3 text-sm transition-colors hover:bg-surface-hover sm:min-h-[34px] ${active ? "border-bleu-atlantis text-bleu-atlantis" : ""}`
            : `inline-flex h-6 w-6 items-center justify-center rounded transition-colors hover:bg-white/15 ${active ? "text-white" : "text-white/70"}`
        }
      >
        {label && <span>{label}</span>}
        {active ? <IoFunnel className="h-3.5 w-3.5" aria-hidden /> : <IoFunnelOutline className="h-3.5 w-3.5" aria-hidden />}
        {label && active && <span className="sr-only">(filtre actif)</span>}
      </PopoverButton>
      <PopoverPanel
        anchor="bottom start"
        className="z-50 flex w-72 flex-col rounded-xl border bg-surface py-2 text-sm normal-case tracking-normal text-content shadow-lg [--anchor-gap:0.25rem]"
      >
        <div className="flex items-center justify-between gap-2 border-b px-3 pb-2">
          <button type="button" onClick={() => onChange(null)} className="text-xs font-medium text-bleu-atlantis hover:underline">
            Tout afficher
          </button>
          <button type="button" onClick={() => onChange([])} className="text-xs text-content-secondary hover:underline">
            Tout décocher
          </button>
        </div>
        {options.length >= SEARCH_FROM && (
          <div className="border-b px-3 py-2">
            <input
              type="search"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Rechercher…"
              aria-label={`Rechercher une valeur de ${column}`}
              className="w-full rounded-md border bg-surface px-2 py-1 text-sm outline-none focus:border-bleu-atlantis"
            />
          </div>
        )}
        <ul className="max-h-72 overflow-y-auto py-1">
          {shown.map((o) => (
            <li key={String(o.value)}>
              <label className="flex cursor-pointer items-center gap-2 px-3 py-1.5 hover:bg-surface-hover">
                <input type="checkbox" checked={isKept(o.value)} onChange={() => toggle(o.value)} className="h-4 w-4 shrink-0 accent-bleu-atlantis" />
                <span className="min-w-0 flex-1 [overflow-wrap:anywhere]">{o.label}</span>
                {o.count !== undefined && <span className="shrink-0 text-xs tabular-nums text-content-muted">{o.count}</span>}
              </label>
            </li>
          ))}
          {shown.length === 0 && <li className="px-3 py-1.5 text-xs text-content-muted">Aucune valeur</li>}
        </ul>
      </PopoverPanel>
    </Popover>
  );
}
