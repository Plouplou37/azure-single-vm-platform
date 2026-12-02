"use client";
// The left margin of a fund's pages, on very large screens: its 3 latest communications and its
// 5 latest official documents. A click shows the item in the preview panel (right); the links at the bottom
// of each module lead to the full tab. On the official documents tab itself the second module would
// repeat the list (« Tous », newest first): left out there.
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useState } from "react";
import { IoArrowForward, IoDocumentAttachOutline } from "react-icons/io5";
import { documentKind, formatSize } from "@/entities/document";
import { latest, shareClassText, type OfficialDocuments } from "@/entities/official-document";
import { CATEGORY_LABEL, frenchDate, type PublicationSummary } from "@/entities/publication";
import { api } from "@/shared/api";
import { SectionTitle } from "@/shared/ui";
import { useFundPreview, useWideScreen } from "./FundPreviewContext";

const PUBLICATIONS = 3;
const DOCUMENTS = 5;

function Module({ title, href, more, children }: { title: string; href: string; more: string; children: React.ReactNode }) {
  return (
    <section className="flex flex-col gap-3 rounded-lg border bg-surface p-4 shadow-sm">
      <SectionTitle title={title} />
      {children}
      <Link href={href} className="inline-flex items-center gap-1 self-start text-xs font-medium text-bleu-atlantis hover:underline">
        {more} <IoArrowForward className="h-3.5 w-3.5" aria-hidden />
      </Link>
    </section>
  );
}

const itemClass = (active: boolean) =>
  `flex w-full min-w-0 flex-col gap-0.5 rounded-md border px-2.5 py-2 text-left transition-colors ${
    active ? "border-bleu-atlantis bg-bleu-atlantis/5" : "border-transparent hover:border-border-hover hover:bg-surface-hover"
  }`;

export function FundSideModules({ fundId }: { fundId: number }) {
  const wide = useWideScreen();
  const onDocumentsTab = usePathname().endsWith("/documents");
  const { selected, select, readIds } = useFundPreview();
  const [publications, setPublications] = useState<PublicationSummary[] | null>(null);
  const [official, setOfficial] = useState<OfficialDocuments | null>(null);

  useEffect(() => {
    if (!wide) return;
    void api<{ rows: PublicationSummary[] }>(`/publications?fund=${fundId}&limit=${PUBLICATIONS}`).then((r) => setPublications(r.ok ? r.data.rows : []));
    void api<OfficialDocuments>(`/funds/${fundId}/official-documents`).then((r) =>
      setOfficial(r.ok ? r.data : { categories: [], documents: [], shareClasses: [], canDeposit: false, canOrganise: false, seesArchived: false }),
    );
  }, [wide, fundId]);

  if (!wide) return null;
  const base = `/fonds/${fundId}`;

  return (
    <>
      <Module title="Dernières communications" href={`${base}/communications`} more="Toutes les communications">
        {!publications ? (
          <p className="text-xs text-content-muted">Chargement…</p>
        ) : publications.length === 0 ? (
          <p className="text-xs text-content-muted">Aucune publication ciblée sur ce fonds.</p>
        ) : (
          <ul className="-mx-1 flex flex-col gap-1">
            {publications.map((p) => {
              const active = selected?.kind === "publication" && selected.id === p.id;
              const unread = p.read === false && !readIds.has(p.id);
              return (
                <li key={p.id}>
                  <button type="button" aria-pressed={active} onClick={() => select({ kind: "publication", id: p.id })} className={itemClass(active)}>
                    <span className="flex items-center gap-1.5 text-[11px] text-content-secondary">
                      {unread && <span className="h-2 w-2 shrink-0 rounded-full bg-bleu-atlantis" aria-label="Non lue" />}
                      <span className="truncate">{CATEGORY_LABEL[p.category] ?? p.category}</span>
                      <span aria-hidden>·</span>
                      <span className="shrink-0">{frenchDate(p.publishedAt)}</span>
                    </span>
                    <span className={`line-clamp-2 text-sm ${unread ? "font-semibold" : "font-medium"}`}>{p.title}</span>
                  </button>
                </li>
              );
            })}
          </ul>
        )}
      </Module>

      {!onDocumentsTab && (
        <Module title="Derniers documents officiels" href={`${base}/documents`} more="Tous les documents officiels">
          {!official ? (
            <p className="text-xs text-content-muted">Chargement…</p>
          ) : official.documents.length === 0 ? (
            <p className="text-xs text-content-muted">Aucun document officiel déposé pour ce fonds.</p>
          ) : (
            <ul className="-mx-1 flex flex-col gap-1">
              {latest(official.documents, DOCUMENTS).map((d) => {
                const active = selected?.kind === "official" && selected.document.id === d.id;
                const category = official.categories.find((c) => c.id === d.categoryId)?.name ?? "";
                return (
                  <li key={d.id}>
                    <button
                      type="button"
                      aria-pressed={active}
                      onClick={() => select({ kind: "official", document: d, category, shareClass: shareClassText(official.shareClasses, d.shareClassId) })}
                      className={itemClass(active)}
                    >
                      <span className="flex min-w-0 items-center gap-1.5 text-sm font-medium">
                        <IoDocumentAttachOutline className="h-4 w-4 shrink-0 text-content-secondary" aria-hidden />
                        <span className="truncate">{d.title}</span>
                      </span>
                      <span className="truncate text-[11px] text-content-secondary">
                        {category} · {documentKind(d.contentType)} · {formatSize(d.size)} · {frenchDate(d.createdAt)}
                      </span>
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
        </Module>
      )}
    </>
  );
}
