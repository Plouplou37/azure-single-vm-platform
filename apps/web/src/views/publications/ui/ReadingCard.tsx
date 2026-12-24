"use client";
// How a publication was received, for its author, the administrators and the auditors: readers
// among the recipients written when it was published, readers who joined since, the e-mails; and
// on demand the list of people.
import { useState } from "react";
import { EMAIL_STATUS_LABEL, readingText, type PublicationDetail, type Reader } from "@/entities/publication";
import { api } from "@/shared/api";
import { errorMessage, parisTime } from "@/shared/lib";
import { Alert, Button, Card, Dialog, Loading, Note } from "@/shared/ui";

export function ReadingCard({ publication: p }: { publication: PublicationDetail }) {
  const [open, setOpen] = useState(false);
  const [readers, setReaders] = useState<Reader[] | null>(null);
  const [error, setError] = useState("");
  const stats = p.stats;
  if (!stats || p.status === "draft") return null;
  const emails = stats.emails;
  const emailed = emails.sent + emails.pending + emails.failed + emails.optedOut + emails.skipped > 0;

  async function show() {
    setOpen(true);
    setError("");
    const result = await api<Reader[]>(`/publications/${p.id}/readers`);
    if (result.ok) setReaders(result.data);
    else setError(errorMessage(result.error));
  }

  return (
    <Card title="Suivi de lecture">
      <dl className="flex flex-col gap-2 text-sm">
        <div className="flex justify-between gap-3">
          <dt className="text-content-secondary">Lectures</dt>
          <dd className="text-right tabular-nums">{readingText(stats.readers, stats.recipients)}</dd>
        </div>
        {stats.lateReaders > 0 && (
          <div className="flex justify-between gap-3">
            <dt className="text-content-secondary">Arrivés depuis</dt>
            <dd className="text-right tabular-nums">{stats.lateReaders}</dd>
          </div>
        )}
        {emailed && (
          <div className="flex justify-between gap-3">
            <dt className="text-content-secondary">E-mails</dt>
            <dd className="text-right tabular-nums">
              {[
                `${emails.sent} envoyé${emails.sent > 1 ? "s" : ""}`,
                emails.pending ? `${emails.pending} en attente` : "",
                emails.optedOut ? `${emails.optedOut} désinscrit${emails.optedOut > 1 ? "s" : ""}` : "",
                emails.failed ? `${emails.failed} en échec` : "",
                emails.skipped ? `${emails.skipped} non envoyé${emails.skipped > 1 ? "s" : ""}` : "",
              ]
                .filter(Boolean)
                .join(" · ")}
            </dd>
          </div>
        )}
      </dl>
      <Button variant="outlined" size="sm" onClick={() => void show()} className="self-start">
        Voir les destinataires
      </Button>

      <Dialog open={open} onClose={() => setOpen(false)} title="Destinataires et lectures" width="xl">
        <Alert>{error}</Alert>
        {!readers ? (
          !error && <Loading />
        ) : readers.length === 0 ? (
          <Note>Personne pour l'instant.</Note>
        ) : (
          <ul className="-my-2 divide-y divide-border/60">
            {readers.map((r) => (
              <li key={r.id} className="flex flex-col gap-0.5 py-2 sm:flex-row sm:items-center sm:justify-between sm:gap-3">
                <div className="min-w-0">
                  <p className="truncate text-sm font-medium">{r.name || r.email}</p>
                  <p className="truncate text-xs text-content-secondary">
                    {[r.organisation, r.atPublication ? null : "arrivé depuis la publication", r.emailStatus ? EMAIL_STATUS_LABEL[r.emailStatus] : null]
                      .filter(Boolean)
                      .join(" · ")}
                  </p>
                </div>
                <span className={`shrink-0 text-xs tabular-nums ${r.readAt ? "" : "text-content-muted"}`}>
                  {r.readAt ? `Lue le ${parisTime(r.readAt)}` : "Pas encore lue"}
                </span>
              </li>
            ))}
          </ul>
        )}
      </Dialog>
    </Card>
  );
}
