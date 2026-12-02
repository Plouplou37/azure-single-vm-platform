"use client";
// The right margin of a fund's pages, on very large screens: the communication or the document
// picked in the side modules, with the way to its own page.
// A communication shows in full (its HTML in the same sandboxed frame as its page); opening it
// here counts as reading it, like opening its page. A document shows its record and downloads; a
// PDF or an image is also drawn by the page (DocumentPreview: PDF.js, never the file opened as a
// page of the site).
import Link from "next/link";
import { useEffect, useState } from "react";
import { IoClose, IoDocumentTextOutline, IoDownloadOutline, IoOpenOutline } from "react-icons/io5";
import { AttachmentList, documentKind, DocumentPreview, formatSize, isPreviewable } from "@/entities/document";
import { personName, type FundDocument } from "@/entities/fund";
import type { OfficialDocument } from "@/entities/official-document";
import { CATEGORY_LABEL, frenchDate, PublicationFrame, type PublicationDetail } from "@/entities/publication";
import { api } from "@/shared/api";
import { errorMessage, frenchDay, parisTime } from "@/shared/lib";
import { Alert, ButtonLink, buttonClass, Loading } from "@/shared/ui";
import { useFundPreview, useWideScreen } from "./FundPreviewContext";

function Frame({ title, onClose, children }: { title: string; onClose: () => void; children: React.ReactNode }) {
  return (
    <section className="flex flex-col gap-3 rounded-lg border bg-surface p-4 shadow-sm" aria-label="Aperçu">
      <div className="flex items-center justify-between gap-2">
        <h2 className="eyebrow">{title}</h2>
        <button
          type="button"
          onClick={onClose}
          aria-label="Fermer l'aperçu"
          className="-mr-1 rounded-md p-1 text-content-secondary transition-colors hover:bg-surface-hover hover:text-content"
        >
          <IoClose className="h-5 w-5" aria-hidden />
        </button>
      </div>
      {children}
    </section>
  );
}

function PublicationPreview({ id, onClose }: { id: number; onClose: () => void }) {
  const { markRead } = useFundPreview();
  const [publication, setPublication] = useState<PublicationDetail | null>(null);
  const [error, setError] = useState("");

  useEffect(() => {
    setPublication(null);
    setError("");
    void api<PublicationDetail>(`/publications/${id}`).then((r) => {
      if (!r.ok) return setError(errorMessage(r.error));
      setPublication(r.data);
      markRead(id);
    });
  }, [id, markRead]);

  return (
    <Frame title="Aperçu de la communication" onClose={onClose}>
      {!publication ? (
        error ? <Alert>{error}</Alert> : <Loading />
      ) : (
        <>
          <div className="flex flex-col gap-1">
            <p className="text-xs text-content-secondary">
              <span className="eyebrow">{CATEGORY_LABEL[publication.category] ?? publication.category}</span> · {frenchDate(publication.publishedAt)}
            </p>
            <h3 className="break-words text-base font-medium">{publication.title}</h3>
          </div>
          <p className="whitespace-pre-line break-words text-sm text-content-secondary">{publication.summary}</p>
          {publication.html && (
            <div className="-mx-4 border-y">
              <PublicationFrame html={publication.html} title={publication.title} />
            </div>
          )}
          <AttachmentList documents={publication.documents} />
          <ButtonLink href={`/publications/${publication.id}`} variant="outlined" icon={<IoOpenOutline className="h-4 w-4" />}>
            Ouvrir en grand
          </ButtonLink>
        </>
      )}
    </Frame>
  );
}

function DocumentPanel({ document: d, onClose }: { document: FundDocument; onClose: () => void }) {
  return (
    <Frame title="Aperçu du document" onClose={onClose}>
      {isPreviewable(d) && <DocumentPreview key={d.id} id={d.id} name={d.name} contentType={d.contentType} />}
      <div className="flex items-start gap-3">
        <span className="flex h-12 w-10 shrink-0 items-center justify-center rounded-md border bg-surface-bg text-content-secondary">
          <IoDocumentTextOutline className="h-6 w-6" aria-hidden />
        </span>
        <div className="min-w-0">
          <h3 className="break-words text-base font-medium">{d.name}</h3>
          <p className="text-xs text-content-secondary">
            {documentKind(d.contentType)} · {formatSize(d.size)}
          </p>
        </div>
      </div>
      <dl className="flex flex-col gap-2 text-sm">
        <div className="flex flex-col gap-0.5">
          <dt className="eyebrow">Déposé par</dt>
          <dd className="break-words">
            {personName(d.uploadedBy)}, le <span className="tabular-nums">{parisTime(d.createdAt)}</span>
          </dd>
        </div>
        <div className="flex flex-col gap-0.5">
          <dt className="eyebrow">Conseil</dt>
          <dd>
            <Link href={`/conseils/${d.request.id}`} className="text-link break-words">
              {d.request.subject}
            </Link>
          </dd>
        </div>
      </dl>
      <div className="flex flex-col gap-2">
        <a href={`/api/documents/${d.id}`} download className={buttonClass({ fullWidth: true })}>
          <IoDownloadOutline className="h-4 w-4" aria-hidden />
          Télécharger
        </a>
        <ButtonLink href={`/conseils/${d.request.id}`} variant="outlined" fullWidth icon={<IoOpenOutline className="h-4 w-4" />}>
          Ouvrir le conseil
        </ButtonLink>
      </div>
    </Frame>
  );
}

function OfficialPanel({ document: d, category, shareClass, onClose }: { document: OfficialDocument; category: string; shareClass: string | null; onClose: () => void }) {
  return (
    <Frame title="Aperçu du document officiel" onClose={onClose}>
      {isPreviewable(d) && <DocumentPreview key={d.documentId} id={d.documentId} name={d.fileName} contentType={d.contentType} />}
      <div className="flex items-start gap-3">
        <span className="flex h-12 w-10 shrink-0 items-center justify-center rounded-md border bg-surface-bg text-content-secondary">
          <IoDocumentTextOutline className="h-6 w-6" aria-hidden />
        </span>
        <div className="min-w-0">
          <h3 className="break-words text-base font-medium">{d.title}</h3>
          <p className="text-xs text-content-secondary">
            {documentKind(d.contentType)} · {formatSize(d.size)}
          </p>
        </div>
      </div>
      <dl className="flex flex-col gap-2 text-sm">
        <div className="flex flex-col gap-0.5">
          <dt className="eyebrow">Catégorie</dt>
          <dd className="break-words">{category}</dd>
        </div>
        <div className="flex flex-col gap-0.5">
          <dt className="eyebrow">Date du document</dt>
          <dd className="tabular-nums">{frenchDay(d.asOf)}</dd>
        </div>
        {shareClass && (
          <div className="flex flex-col gap-0.5">
            <dt className="eyebrow">Part</dt>
            <dd className="break-words">{shareClass}</dd>
          </div>
        )}
        {d.createdBy && (
          <div className="flex flex-col gap-0.5">
            <dt className="eyebrow">Déposé par</dt>
            <dd className="break-words">
              {personName(d.createdBy)}, le <span className="tabular-nums">{parisTime(d.createdAt)}</span>
            </dd>
          </div>
        )}
        {d.archivedAt && (
          <div className="flex flex-col gap-0.5">
            <dt className="eyebrow">Archivé</dt>
            <dd className="tabular-nums">le {parisTime(d.archivedAt)}</dd>
          </div>
        )}
      </dl>
      <a href={`/api/documents/${d.documentId}`} download className={buttonClass({ fullWidth: true })}>
        <IoDownloadOutline className="h-4 w-4" aria-hidden />
        Télécharger
      </a>
    </Frame>
  );
}

export function FundPreviewPanel() {
  const wide = useWideScreen();
  const { selected, select } = useFundPreview();
  if (!wide) return null;
  const close = () => select(null);

  if (selected?.kind === "publication") return <PublicationPreview id={selected.id} onClose={close} />;
  if (selected?.kind === "document") return <DocumentPanel document={selected.document} onClose={close} />;
  if (selected?.kind === "official") return <OfficialPanel document={selected.document} category={selected.category} shareClass={selected.shareClass} onClose={close} />;
  return (
    <section className="flex flex-col gap-2 rounded-lg border border-dashed bg-surface/60 p-4 text-sm text-content-muted">
      <h2 className="eyebrow">Aperçu</h2>
      <p>Cliquez sur une communication ou un document dans la colonne de gauche pour l'afficher ici, sans quitter la fiche.</p>
    </section>
  );
}
