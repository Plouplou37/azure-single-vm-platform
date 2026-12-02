"use client";
// One publication, as its readers see it: type and date, title, its text (links made clickable),
// its photos as a gallery, its other documents; the HTML content of the older ones in its
// sandboxed frame. Banners for a draft, a withdrawn one, a correction and what it
// corrects. On the side: the actions, the details and, for its author, the administrators and
// the auditors, the reading figures.
// On phones: the actions, then the content, then the details; from lg up the content takes the
// left two thirds.
import Link from "next/link";
import { useCallback, useEffect, useState, type ReactNode } from "react";
import { AttachmentList, isPhoto, PhotoGallery } from "@/entities/document";
import {
  audienceText,
  CATEGORY_LABEL,
  frenchDate,
  personName,
  PublicationFrame,
  PublicationStatusPill,
  type PublicationDetail,
} from "@/entities/publication";
import { hasActions, PublicationActions } from "@/features/publication-actions";
import { api } from "@/shared/api";
import { errorMessage, parisTime } from "@/shared/lib";
import { Alert, BackLink, Card, LinkedText, Loading, StatusPill } from "@/shared/ui";
import { ReadingCard } from "./ReadingCard";

function Detail({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="flex min-w-0 flex-col gap-0.5">
      <dt className="eyebrow">{label}</dt>
      <dd className="break-words text-sm">{children}</dd>
    </div>
  );
}

function Banner({ tone, children }: { tone: "warning" | "error" | "info"; children: ReactNode }) {
  const style = {
    warning: "border-theme-warning/40 bg-theme-warning-bg",
    error: "border-theme-error/40 bg-theme-error-bg",
    info: "border-bleu-atlantis/40 bg-bleu-atlantis/5",
  }[tone];
  return <div className={`rounded-md border px-3 py-2 text-sm ${style}`}>{children}</div>;
}

export function PublicationDetailPage({ id }: { id: string }) {
  const [p, setP] = useState<PublicationDetail | null>(null);
  const [error, setError] = useState("");

  const load = useCallback(async () => {
    const result = await api<PublicationDetail>(`/publications/${encodeURIComponent(id)}`);
    if (result.ok) setP(result.data);
    else setError(errorMessage(result.error));
  }, [id]);
  useEffect(() => void load(), [load]);

  if (!p) return error ? <Alert>{error}</Alert> : <Loading />;

  const actions = hasActions(p);
  const photos = p.documents.filter(isPhoto);
  const files = p.documents.filter((d) => !isPhoto(d));

  return (
    <>
      <BackLink href="/publications" label="Toutes les publications" className="-ml-2 lg:hidden" />

      <header className="flex flex-col gap-2">
        <div className="flex flex-wrap items-center gap-2 text-xs text-content-secondary">
          {p.status !== "published" && <PublicationStatusPill status={p.status} />}
          {p.correctsId !== null && <StatusPill tone="warning">Rectificatif</StatusPill>}
          <span className="eyebrow">{CATEGORY_LABEL[p.category] ?? p.category}</span>
          {p.publishedAt && (
            <>
              <span aria-hidden>·</span>
              <span>{frenchDate(p.publishedAt)}</span>
            </>
          )}
        </div>
        <h1 className="break-words text-xl font-medium tracking-tight sm:text-2xl">{p.title}</h1>
      </header>

      {p.status === "draft" && (
        <Banner tone="warning">
          Brouillon : vous seul et les administrateurs le voyez, tel que ses destinataires le verront. Relisez-le, puis publiez-le.
        </Banner>
      )}
      {p.status === "withdrawn" && (
        <Banner tone="error">
          Retirée le {parisTime(p.withdrawnAt)}
          {p.withdrawnBy ? ` par ${personName(p.withdrawnBy)}` : ""} : ses destinataires ne la voient plus.
          {p.withdrawReason && <span className="mt-1 block whitespace-pre-wrap">Motif : {p.withdrawReason}</span>}
        </Banner>
      )}
      {p.corrects && (
        <Banner tone="info">
          Rectificatif de{" "}
          <Link href={`/publications/${p.corrects.id}`} className="text-link">
            « {p.corrects.title} »
          </Link>
          {p.corrects.publishedAt ? `, publiée le ${frenchDate(p.corrects.publishedAt)}` : ""}.
        </Banner>
      )}
      {p.corrections.map((c) => (
        <Banner key={c.id} tone="warning">
          Cette publication a été rectifiée{c.publishedAt ? ` le ${frenchDate(c.publishedAt)}` : ""} : lisez{" "}
          <Link href={`/publications/${c.id}`} className="text-link">
            « {c.title} »
          </Link>
          .
        </Banner>
      ))}

      <div className="grid gap-5 lg:grid-cols-[minmax(0,2fr)_minmax(0,1fr)] lg:items-start">
        {actions && (
          <Card title="Actions" rail className="lg:col-start-2 lg:row-start-1">
            <PublicationActions publication={p} onChange={() => void load()} />
          </Card>
        )}

        <Card className="lg:col-start-1 lg:row-span-2 lg:row-start-1">
          <LinkedText text={p.summary} className="text-base leading-relaxed" />
          <PhotoGallery photos={photos} />
          {p.html && (
            <div className="-mx-4 border-y sm:-mx-5">
              <PublicationFrame html={p.html} title={p.title} />
            </div>
          )}
          {files.length > 0 && (
            <div className="flex flex-col gap-2">
              <h2 className="eyebrow">Documents</h2>
              <AttachmentList documents={files} />
            </div>
          )}
        </Card>

        <div className={`flex flex-col gap-5 lg:col-start-2 ${actions ? "lg:row-start-2" : "lg:row-start-1"}`}>
          <Card title="Détails">
            <dl className="grid grid-cols-2 gap-x-4 gap-y-3 lg:grid-cols-1">
              <Detail label="Type">{CATEGORY_LABEL[p.category] ?? p.category}</Detail>
              <Detail label="Destinataires">{audienceText(p)}</Detail>
              <Detail label="Auteur">{personName(p.author)}</Detail>
              <Detail label={p.publishedAt ? "Publiée le" : "Modifié le"}>{parisTime(p.publishedAt ?? p.updatedAt)}</Detail>
              {(p.actions.publish || p.stats) && <Detail label="E-mail">{p.sendEmail ? "Envoyé aux destinataires" : "Pas d'e-mail"}</Detail>}
            </dl>
          </Card>
          <ReadingCard publication={p} />
        </div>
      </div>
    </>
  );
}
