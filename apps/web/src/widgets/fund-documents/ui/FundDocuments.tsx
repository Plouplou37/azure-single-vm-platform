"use client";
// The attachments of a fund's conseils (« Pièces jointes » tab), newest first: each one downloads
// (never opens inside the site) and leads to its conseil. 50 at a time. The fund's official
// documents are in their own tab (widgets/fund-official-documents).
import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { IoDocumentAttachOutline, IoDownloadOutline } from "react-icons/io5";
import { formatSize } from "@/entities/document";
import { personName, type FundDocument } from "@/entities/fund";
import { api } from "@/shared/api";
import { errorMessage, parisTime } from "@/shared/lib";
import { Alert, Button, EmptyState, Loading } from "@/shared/ui";

export function FundDocuments({ fundId }: { fundId: number }) {
  const [rows, setRows] = useState<FundDocument[] | null>(null);
  const [more, setMore] = useState(false);
  const [page, setPage] = useState(0);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  const load = useCallback(
    async (p: number) => {
      setBusy(true);
      setError("");
      const result = await api<{ rows: FundDocument[]; more: boolean }>(`/funds/${fundId}/documents${p ? `?page=${p}` : ""}`);
      setBusy(false);
      if (!result.ok) return setError(errorMessage(result.error));
      setRows((previous) => (p ? [...(previous ?? []), ...result.data.rows] : result.data.rows));
      setMore(result.data.more);
      setPage(p);
    },
    [fundId],
  );
  useEffect(() => void load(0), [load]);

  if (!rows) return error ? <Alert>{error}</Alert> : <Loading />;

  return (
    <div className="flex flex-col gap-4">
      <Alert>{error}</Alert>
      {rows.length === 0 ? (
        <EmptyState>Aucune pièce jointe dans les conseils de ce fonds pour l'instant.</EmptyState>
      ) : (
        <ul className="-my-2 divide-y divide-border/60">
          {rows.map((d) => (
            <li key={d.id} className="flex flex-col gap-1 py-2.5 sm:flex-row sm:items-center sm:gap-3">
              <a
                href={`/api/documents/${d.id}`}
                download
                className="group flex min-h-10 min-w-0 flex-1 items-center gap-2 rounded-md border bg-surface px-2.5 py-1.5 text-sm transition-colors hover:border-bleu-atlantis/60"
              >
                <IoDocumentAttachOutline className="h-4 w-4 shrink-0 text-content-secondary" aria-hidden />
                <span className="min-w-0 flex-1 truncate">{d.name}</span>
                <span className="shrink-0 text-xs tabular-nums text-content-muted">{formatSize(d.size)}</span>
                <IoDownloadOutline className="h-4 w-4 shrink-0 text-content-secondary group-hover:text-bleu-atlantis" aria-label="Télécharger" />
              </a>
              <div className="min-w-0 text-xs text-content-secondary sm:w-72 sm:shrink-0">
                <Link href={`/conseils/${d.request.id}`} className="text-link block truncate">
                  {d.request.subject}
                </Link>
                <span className="block truncate">
                  {personName(d.uploadedBy)} · <span className="tabular-nums">{parisTime(d.createdAt)}</span>
                </span>
              </div>
            </li>
          ))}
        </ul>
      )}
      {more && (
        <Button variant="outlined" busy={busy} onClick={() => void load(page + 1)} className="self-center">
          Pièces jointes plus anciennes
        </Button>
      )}
    </div>
  );
}
