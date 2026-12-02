"use client";
// The publisher's publications, every status (administrators and auditors: everyone's): drafts to
// finish, published ones with how many of their recipients read them, withdrawn ones. The status
// filter in the column on the left, the list on the right.
import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import {
  audienceText,
  CATEGORY_LABEL,
  frenchDate,
  personName,
  PublicationStatusPill,
  readingText,
  STATUS,
  type ManagedPublication,
  type PublicationStatus,
} from "@/entities/publication";
import { api } from "@/shared/api";
import { errorMessage, parisTime } from "@/shared/lib";
import { Alert, Button, Card, EmptyState, Loading, SelectField, SideLayout, Table, TBody, Td, Th, THead, Tr } from "@/shared/ui";

const STATUSES = Object.entries(STATUS) as [PublicationStatus, { label: string }][];

export function ManagedPublications({ showAuthor }: { showAuthor: boolean }) {
  const [status, setStatus] = useState("");
  const [rows, setRows] = useState<ManagedPublication[] | null>(null);
  const [more, setMore] = useState(false);
  const [page, setPage] = useState(0);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  const load = useCallback(async (s: string, p: number) => {
    setBusy(true);
    setError("");
    const params = new URLSearchParams();
    if (s) params.set("status", s);
    if (p) params.set("page", String(p));
    const result = await api<{ rows: ManagedPublication[]; more: boolean }>(`/publications/manage?${params}`);
    setBusy(false);
    if (!result.ok) return setError(errorMessage(result.error));
    setRows((previous) => (p ? [...(previous ?? []), ...result.data.rows] : result.data.rows));
    setMore(result.data.more);
    setPage(p);
  }, []);
  useEffect(() => void load(status, 0), [load, status]);

  return (
    <SideLayout
      sideLabel="Filtres"
      side={
        <Card title="Filtres" rail>
          <SelectField label="Statut" required={false} value={status} onChange={(e) => setStatus(e.target.value)}>
            <option value="">Tous les statuts</option>
            {STATUSES.map(([value, { label }]) => (
              <option key={value} value={value}>
                {label}
              </option>
            ))}
          </SelectField>
        </Card>
      }
    >
      <Alert>{error}</Alert>

      {!rows ? (
        <Loading />
      ) : rows.length === 0 ? (
        <EmptyState>{status ? "Aucune publication avec ce statut." : "Aucune publication pour l'instant."}</EmptyState>
      ) : (
        <Table caption="Publications">
          <THead>
            <Th>Publication</Th>
            <Th>Statut</Th>
            <Th>Destinataires</Th>
            <Th>Lectures</Th>
            <Th className="text-right">Date</Th>
          </THead>
          <TBody>
            {rows.map((p) => (
              <Tr key={p.id} className="relative">
                <Td main>
                  <div className="min-w-0">
                    <Link href={`/publications/${p.id}`} className="font-medium after:absolute after:inset-0 hover:text-bleu-atlantis">
                      {p.title}
                    </Link>
                    <div className="text-xs text-content-secondary">
                      {CATEGORY_LABEL[p.category] ?? p.category}
                      {p.correctsId !== null && " · rectificatif"}
                      {showAuthor && ` · par ${personName(p.author)}`}
                    </div>
                  </div>
                </Td>
                <Td label="Statut">
                  <PublicationStatusPill status={p.status} />
                </Td>
                <Td label="Destinataires" className="text-content-secondary">
                  <span className="line-clamp-2">{audienceText(p)}</span>
                </Td>
                <Td label="Lectures" className="text-content-secondary">
                  {p.recipients === null ? "—" : readingText(p.readers, p.recipients)}
                </Td>
                <Td label="Date" className="text-content-secondary md:text-right">
                  <span className="whitespace-nowrap text-xs tabular-nums">
                    {p.publishedAt ? frenchDate(p.publishedAt) : `modifié ${parisTime(p.updatedAt)}`}
                  </span>
                </Td>
              </Tr>
            ))}
          </TBody>
        </Table>
      )}

      {more && rows && (
        <Button variant="outlined" busy={busy} onClick={() => void load(status, page + 1)} className="self-center">
          Publications plus anciennes
        </Button>
      )}
    </SideLayout>
  );
}
