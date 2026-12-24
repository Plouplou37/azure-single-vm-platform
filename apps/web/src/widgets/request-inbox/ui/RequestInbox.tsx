"use client";
// The other conseils of the same fund (or of the same range), to go from one to the next without
// going back to the list: all of them first, the open ones, or what waits for me; searched by
// subject or reference. A dot marks those
// with something unread; the one on screen is highlighted. Follows the changes as they happen.
import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { IoSearch } from "react-icons/io5";
import { requestLabel, RequestStatusPill, type RequestSummary } from "@/entities/request";
import { api } from "@/shared/api";
import { useLive } from "@/shared/lib/live";
import { FIELD_CLASS, Spinner } from "@/shared/ui";

type Filter = "todo" | "open" | "all";
const FILTERS: [Filter, string][] = [
  ["all", "Tous"],
  ["open", "Ouverts"],
  ["todo", "À traiter"],
];

// "14:03" today, "12/11" this year, "12/11/2025" before
function when(iso: string): string {
  const d = new Date(iso);
  const day = (x: Date, o: Intl.DateTimeFormatOptions) => x.toLocaleDateString("fr-FR", { timeZone: "Europe/Paris", ...o });
  const now = new Date();
  if (day(d, {}) === day(now, {})) return d.toLocaleTimeString("fr-FR", { timeZone: "Europe/Paris", hour: "2-digit", minute: "2-digit" });
  if (day(d, { year: "numeric" }) === day(now, { year: "numeric" })) return day(d, { day: "2-digit", month: "2-digit" });
  return day(d, { day: "2-digit", month: "2-digit", year: "numeric" });
}

export function RequestInbox({ scope, currentId }: { scope: { fund: number } | { range: number }; currentId: number }) {
  const [filter, setFilter] = useState<Filter>("all");
  const scopeKey = "fund" in scope ? `fund=${scope.fund}` : `range=${scope.range}`;
  const [search, setSearch] = useState("");
  const [query, setQuery] = useState("");
  const [rows, setRows] = useState<RequestSummary[] | null>(null);
  const [unread, setUnread] = useState<Set<number>>(new Set());

  // Searched a moment after the last key, not on every key
  useEffect(() => {
    const t = setTimeout(() => setQuery(search.trim()), 250);
    return () => clearTimeout(t);
  }, [search]);

  const load = useCallback(async () => {
    const params = new URLSearchParams(scopeKey);
    if (filter === "todo") params.set("todo", "1");
    if (filter === "open") params.set("status", "open");
    if (query) params.set("q", query);
    const [list, news] = await Promise.all([
      api<{ rows: RequestSummary[] }>(`/requests?${params}`),
      api<{ rows: { request: { id: number } }[] }>("/notifications?unread=1"),
    ]);
    setRows(list.ok ? list.data.rows : []);
    if (news.ok) setUnread(new Set(news.data.rows.map((n) => n.request.id)));
  }, [scopeKey, filter, query]);

  useEffect(() => void load(), [load]);
  useLive("request", () => void load());
  useLive("notification", () => void load());

  return (
    <div className="flex min-h-0 flex-col gap-3">
      <div className="flex rounded-md border bg-surface p-0.5" role="tablist" aria-label="Filtrer les conseils">
        {FILTERS.map(([key, label]) => (
          <button
            key={key}
            type="button"
            role="tab"
            aria-selected={filter === key}
            onClick={() => setFilter(key)}
            className={`flex-1 rounded px-2 py-1 text-xs transition-colors ${filter === key ? "bg-bleu-atlantis/10 font-medium text-bleu-atlantis" : "text-content-secondary hover:text-content"}`}
          >
            {label}
          </button>
        ))}
      </div>
      <label className="relative">
        <span className="sr-only">Rechercher un conseil</span>
        <IoSearch className="pointer-events-none absolute left-2.5 top-1/2 h-4 w-4 -translate-y-1/2 text-content-muted" aria-hidden />
        <input type="search" value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Objet ou référence" maxLength={100} className={`${FIELD_CLASS} pl-8`} />
      </label>

      {!rows ? (
        <Spinner />
      ) : rows.length === 0 ? (
        <p className="px-1 text-sm text-content-secondary">{query ? "Aucun conseil ne correspond." : filter === "todo" ? "Rien à traiter." : "Aucun conseil."}</p>
      ) : (
        <ul className="flex flex-col gap-1">
          {rows.map((r) => {
            const current = r.id === currentId;
            const isNew = unread.has(r.id) && !current;
            return (
              <li key={r.id}>
                <Link
                  href={`/conseils/${r.id}`}
                  aria-current={current ? "page" : undefined}
                  className={`flex flex-col gap-1 rounded-lg border px-3 py-2 transition-colors ${
                    current ? "border-bleu-atlantis/50 bg-bleu-atlantis/5" : "border-transparent hover:border-border hover:bg-surface/80"
                  }`}
                >
                  <span className="flex items-center gap-2">
                    {isNew && <span className="h-2 w-2 shrink-0 rounded-full bg-bleu-atlantis" aria-label="Non lu" />}
                    <span className={`min-w-0 flex-1 truncate text-sm ${isNew ? "font-semibold" : "font-medium"}`}>{r.subject || "Sans objet"}</span>
                    <span className="shrink-0 text-[11px] tabular-nums text-content-muted">{when(r.updatedAt)}</span>
                  </span>
                  <span className="flex items-center gap-2">
                    <RequestStatusPill status={r.status} />
                    <span className="truncate font-mono text-[11px] text-content-secondary">{requestLabel(r)}</span>
                  </span>
                </Link>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
