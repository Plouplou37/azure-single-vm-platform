"use client";
// The publications the user can see, newest first, as cards (with its first photo on top, when it
// has photos): filters on the type, a range (the publications targeted at it: access is given by
// range), and what they have not opened yet. 20 at a time.
// fundId: the publications targeted at one fund (the fund's page), without the range filter; the
// filters sit above the cards. Without it (the « Publications » page) they sit in the column on the left.
import { useCallback, useEffect, useState } from "react";
import { PhotoCover } from "@/entities/document";
import type { MyFund } from "@/entities/fund";
import { CATEGORY_LABEL, PublicationCard, type Category, type PublicationSummary } from "@/entities/publication";
import { api } from "@/shared/api";
import { errorMessage } from "@/shared/lib";
import { Alert, Button, Card, EmptyState, Loading, SELECT_CLASS, SelectField, SideLayout } from "@/shared/ui";

type Filters = { category: string; range: string; fund: string; unread: boolean };
const CATEGORIES = Object.entries(CATEGORY_LABEL) as [Category, string][];

export function PublicationFeed({ fundId }: { fundId?: number } = {}) {
  const [filters, setFilters] = useState<Filters>({ category: "", range: "", fund: fundId ? String(fundId) : "", unread: false });
  const [rows, setRows] = useState<PublicationSummary[] | null>(null);
  const [more, setMore] = useState(false);
  const [page, setPage] = useState(0);
  const [ranges, setRanges] = useState<{ id: number; name: string }[]>([]);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  const load = useCallback(async (f: Filters, p: number) => {
    setBusy(true);
    setError("");
    const params = new URLSearchParams();
    if (f.category) params.set("category", f.category);
    if (f.range) params.set("range", f.range);
    if (f.fund) params.set("fund", f.fund);
    if (f.unread) params.set("unread", "1");
    if (p) params.set("page", String(p));
    const result = await api<{ rows: PublicationSummary[]; more: boolean }>(`/publications?${params}`);
    setBusy(false);
    if (!result.ok) return setError(errorMessage(result.error));
    setRows((previous) => (p ? [...(previous ?? []), ...result.data.rows] : result.data.rows));
    setMore(result.data.more);
    setPage(p);
  }, []);

  useEffect(() => void load(filters, 0), [load, filters]);
  // The ranges the user follows (administrators and auditors follow none: no range filter for them)
  useEffect(() => {
    if (fundId) return;
    void api<MyFund[]>("/funds").then((r) => {
      if (!r.ok) return;
      const followed = new Map(r.data.filter((f) => f.side !== null && f.range).map((f) => [f.range!.id, f.range!.name]));
      setRanges([...followed].map(([id, name]) => ({ id, name })).sort((a, b) => a.name.localeCompare(b.name, "fr")));
    });
  }, [fundId]);

  const set = (change: Partial<Filters>) => setFilters((f) => ({ ...f, ...change }));
  const filtered = filters.category !== "" || filters.range !== "" || filters.unread;

  const categoryOptions = (
    <>
      <option value="">Tous les types</option>
      {CATEGORIES.map(([value, label]) => (
        <option key={value} value={value}>
          {label}
        </option>
      ))}
    </>
  );
  const unread = (
    <label className="flex min-h-10 cursor-pointer items-center gap-2 rounded-md border bg-surface px-3 text-sm sm:min-h-[34px]">
      <input type="checkbox" checked={filters.unread} onChange={(e) => set({ unread: e.target.checked })} className="accent-[#3ea0d9]" />
      Non lues seulement
    </label>
  );

  const list = (
    <>
      <Alert>{error}</Alert>

      {!rows ? (
        <Loading />
      ) : rows.length === 0 ? (
        <EmptyState>
          {filtered ? "Aucune publication pour ces filtres." : fundId ? "Aucune publication ciblée sur ce fonds pour l'instant." : "Aucune publication pour l'instant."}
        </EmptyState>
      ) : (
        // A mosaic: two tiles a row, three on very large screens
        <ul className="grid gap-4 sm:grid-cols-2 2xl:grid-cols-3">
          {rows.map((p) => (
            <li key={p.id}>
              <PublicationCard publication={p} cover={p.photos?.length ? <PhotoCover photos={p.photos} className="h-full w-full" /> : undefined} />
            </li>
          ))}
        </ul>
      )}

      {more && rows && (
        <Button variant="outlined" busy={busy} onClick={() => void load(filters, page + 1)} className="self-center">
          Publications plus anciennes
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
            <SelectField label="Type" required={false} value={filters.category} onChange={(e) => set({ category: e.target.value })}>
              {categoryOptions}
            </SelectField>
            {ranges.length > 0 && (
              <SelectField label="Gamme" required={false} value={filters.range} onChange={(e) => set({ range: e.target.value })}>
                <option value="">Toutes les gammes</option>
                {ranges.map((r) => (
                  <option key={r.id} value={r.id}>
                    {r.name}
                  </option>
                ))}
              </SelectField>
            )}
            {unread}
          </Card>
        }
      >
        {list}
      </SideLayout>
    );

  // A fund's page: the filters on one line above the cards from sm up, stacked on phones
  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-col gap-3 sm:flex-row sm:flex-wrap sm:items-center">
        <select aria-label="Type" value={filters.category} onChange={(e) => set({ category: e.target.value })} className={`${SELECT_CLASS} sm:w-60`}>
          {categoryOptions}
        </select>
        {unread}
      </div>
      {list}
    </div>
  );
}
