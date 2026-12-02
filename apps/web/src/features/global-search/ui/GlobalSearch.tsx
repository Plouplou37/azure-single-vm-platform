"use client";
// The search, typed straight into its field:
// - in the side bar (computers, `inSideBar`) the field under the logo; the results open beside the bar;
// - in the top bar (phones and tablets) a magnifying glass that opens the field and its results below.
// The results come as one types,
// grouped by kind: funds (name, or a share class's name, ISIN or ticker), conseils (subject or
// reference), official documents (title or file name), publications (title or summary). Arrows to
// move, Enter or a click to open one, Escape or a click outside to close. The API applies each
// one's access rules: only what the person may see.
import { Combobox, ComboboxInput, ComboboxOption, ComboboxOptions, Popover, PopoverButton, PopoverPanel } from "@headlessui/react";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { IoSearch, IoSearchOutline } from "react-icons/io5";
import { CATEGORY_LABEL, PublicationStatusPill } from "@/entities/publication";
import { fundsLabel, RequestStatusPill, type RequestSummary } from "@/entities/request";
import { api } from "@/shared/api";
import { frenchDay, parisTime } from "@/shared/lib";
import { FIELD_CLASS, StatusPill } from "@/shared/ui";
import { DELAY_MS, MIN_LENGTH, searchText, SHOWN, type SearchResults } from "../model/types";

type Item = { key: string; href: string; title: string; detail: ReactNode; aside?: ReactNode };
type Group = { title: string; items: Item[]; more: boolean };
type Found = SearchResults & { conseils: { rows: RequestSummary[]; more: boolean } };
type State = "idle" | "searching" | "done" | "failed";

function groupsOf(found: Found): Group[] {
  const { funds, conseils, documents, publications } = found;
  const groups: Group[] = [
    {
      title: "Fonds",
      more: funds.more,
      items: funds.rows.map((f) => ({
        key: `fund-${f.id}`,
        href: `/fonds/${f.id}`,
        title: f.name,
        detail: f.shareClass,
        aside: !f.active && <StatusPill tone="neutral">Désactivé</StatusPill>,
      })),
    },
    {
      title: "Conseils",
      more: conseils.more || conseils.rows.length > SHOWN,
      items: conseils.rows.slice(0, SHOWN).map((r) => ({
        key: `request-${r.id}`,
        href: `/conseils/${r.id}`,
        title: r.subject,
        detail: `${r.reference ?? "Brouillon"} · ${fundsLabel(r)}`,
        aside: <RequestStatusPill status={r.status} />,
      })),
    },
    {
      title: "Documents officiels",
      more: documents.more,
      items: documents.rows.map((d) => ({
        key: `document-${d.id}`,
        href: `/fonds/${d.fund.id}/documents`,
        title: d.title,
        detail: `${d.fund.name} · ${d.category} · ${frenchDay(d.asOf)}`,
        aside: d.archived && <StatusPill tone="neutral">Archivé</StatusPill>,
      })),
    },
    {
      title: "Publications",
      more: publications.more,
      items: publications.rows.map((p) => ({
        key: `publication-${p.id}`,
        href: `/publications/${p.id}`,
        title: p.title,
        detail: [CATEGORY_LABEL[p.category] ?? "Publication", p.publishedAt ? parisTime(p.publishedAt) : null].filter(Boolean).join(" · "),
        aside: p.status !== "published" && <PublicationStatusPill status={p.status} />,
      })),
    },
  ];
  return groups.filter((g) => g.items.length > 0);
}

// The text typed, and what was found for it: searched a moment after the last key
function useSearch() {
  const [query, setQuery] = useState("");
  const [found, setFound] = useState<Found | null>(null);
  const [state, setState] = useState<State>("idle");
  const latest = useRef(0); // the last search started: an older answer arriving late is dropped
  const text = searchText(query);

  useEffect(() => {
    const id = ++latest.current;
    if (text.length < MIN_LENGTH) {
      setFound(null);
      setState("idle");
      return;
    }
    setState("searching");
    const timer = setTimeout(async () => {
      const q = encodeURIComponent(text);
      const [results, conseils] = await Promise.all([
        api<SearchResults>(`/search?q=${q}`),
        api<{ rows: RequestSummary[]; more: boolean }>(`/requests?q=${q}`),
      ]);
      if (id !== latest.current) return;
      if (!results.ok) {
        setFound(null);
        setState("failed");
        return;
      }
      setFound({ ...results.data, conseils: conseils.ok ? conseils.data : { rows: [], more: false } });
      setState("done");
    }, DELAY_MS);
    return () => clearTimeout(timer);
  }, [text]);

  return { query, setQuery, text, state, groups: found ? groupsOf(found) : [] };
}

// Inside the ComboboxOptions: the groups found, or a line saying what to type or why nothing shows
function Results({ groups, state, text }: { groups: Group[]; state: State; text: string }) {
  return (
    <>
      {groups.map((g) => (
        <div key={g.title} role="group" aria-label={g.title} className="px-2 py-2">
          <p className="eyebrow px-2 pb-1">{g.title}</p>
          {g.items.map((item) => (
            <ComboboxOption
              key={item.key}
              value={item}
              className="flex cursor-pointer items-start justify-between gap-3 rounded-lg px-2 py-2 data-[focus]:bg-bleu-atlantis/10"
            >
              <span className="min-w-0">
                <span className="block truncate text-sm font-medium">{item.title}</span>
                {item.detail && <span className="block truncate text-xs text-content-secondary">{item.detail}</span>}
              </span>
              {item.aside && <span className="shrink-0">{item.aside}</span>}
            </ComboboxOption>
          ))}
          {g.more && <p className="px-2 pt-1 text-xs text-content-muted">D'autres résultats : précisez la recherche.</p>}
        </div>
      ))}
      {groups.length === 0 && (
        <p className="px-4 py-4 text-xs text-content-secondary" role="status">
          {state === "idle"
            ? "Un fonds par son nom ou l'ISIN d'une part, un conseil par son objet ou sa référence, un document officiel par son titre, une publication par son titre ou son résumé."
            : state === "searching"
              ? "Recherche…"
              : state === "failed"
                ? "Recherche indisponible pour l'instant : réessayez dans un instant."
                : `Aucun résultat pour « ${text} ».`}
        </p>
      )}
    </>
  );
}

const PANEL_CLASS = "z-50 flex flex-col rounded-2xl border bg-surface shadow-lg transition duration-150 ease-out";

// Computers: the field is in the side bar, and the results open beside it as soon as it has the focus
function SideBarSearch() {
  const router = useRouter();
  const { query, setQuery, text, state, groups } = useSearch();
  const input = useRef<HTMLInputElement>(null);

  function open(item: Item | null) {
    if (!item) return;
    setQuery("");
    input.current?.blur();
    router.push(item.href);
  }

  return (
    <Combobox value={null} onChange={open} immediate>
      <div className="relative px-3">
        <IoSearchOutline className="pointer-events-none absolute left-6 top-1/2 h-4 w-4 -translate-y-1/2 text-content-muted" aria-hidden />
        <ComboboxInput
          ref={input}
          aria-label="Rechercher"
          placeholder="Rechercher"
          maxLength={100}
          autoComplete="off"
          // The input follows `query`, whatever the Combobox does with it when it opens or closes
          value={query}
          displayValue={() => query}
          onChange={(e) => setQuery(e.target.value)}
          // The fields' border, after the sibling app: the blue-green gradient runs left to right on the focus
          className="input-gradient-border h-9 w-full rounded-lg pl-9 pr-2 text-sm text-content outline-none placeholder:text-content-muted"
        />
      </div>
      <ComboboxOptions
        // Beside the side bar, as the notifications. Not modal: the page still scrolls behind it
        anchor={{ to: "right start", gap: 28, padding: 8 }}
        modal={false}
        transition
        className={`${PANEL_CLASS} max-h-[min(70vh,var(--anchor-max-height))] w-[32rem] overflow-y-auto data-[closed]:-translate-x-1 data-[closed]:opacity-0`}
      >
        <Results groups={groups} state={state} text={text} />
      </ComboboxOptions>
    </Combobox>
  );
}

// Phones and tablets: the field opens under the magnifying glass, with the results below it
function SearchBox({ close }: { close: () => void }) {
  const router = useRouter();
  const { setQuery, text, state, groups } = useSearch();

  function open(item: Item | null) {
    if (!item) return;
    close();
    router.push(item.href);
  }

  return (
    <Combobox value={null} onChange={open}>
      <div className="relative border-b p-3">
        <IoSearch className="pointer-events-none absolute left-[1.375rem] top-1/2 h-4 w-4 -translate-y-1/2 text-content-muted" aria-hidden />
        <ComboboxInput
          autoFocus
          aria-label="Rechercher"
          placeholder="Fonds, ISIN, conseil, document, publication…"
          maxLength={100}
          autoComplete="off"
          className={`${FIELD_CLASS} pl-8`}
          onChange={(e) => setQuery(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Escape") close();
          }}
        />
      </div>
      <ComboboxOptions static className="min-h-0 flex-1 overflow-y-auto">
        <Results groups={groups} state={state} text={text} />
      </ComboboxOptions>
    </Combobox>
  );
}

export function GlobalSearch({ inSideBar = false }: { inSideBar?: boolean }) {
  if (inSideBar) return <SideBarSearch />;
  return (
    <Popover>
      <PopoverButton
        aria-label="Rechercher"
        title="Rechercher"
        className="inline-flex h-10 w-10 items-center justify-center rounded-lg transition-colors hover:text-bleu-atlantis focus:outline-none data-[open]:text-bleu-atlantis"
      >
        <IoSearchOutline className="h-6 w-6" aria-hidden />
      </PopoverButton>
      <PopoverPanel
        anchor={{ to: "bottom end", gap: 12, padding: 8 }}
        transition
        className={`${PANEL_CLASS} max-h-[min(70vh,var(--anchor-max-height))] w-[calc(100vw-1rem)] overflow-hidden data-[closed]:-translate-y-1 data-[closed]:opacity-0 sm:w-[32rem]`}
      >
        {({ close }) => <SearchBox close={close} />}
      </PopoverPanel>
    </Popover>
  );
}
