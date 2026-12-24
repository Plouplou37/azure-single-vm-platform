"use client";
// What the users told the team (« Donner mon avis »), newest first: who, from which page, when, and
// whether it has been dealt with. An administrator marks one handled, or reopens it, at once:
// frequent and easily undone. Searched by text, person, organisation or page, filtered on the
// status as in a spreadsheet (ColumnFilter): the whole list is loaded. Auditors read it.
import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { IoSearchOutline } from "react-icons/io5";
import { api } from "@/shared/api";
import { errorMessage, parisTime } from "@/shared/lib";
import { Alert, Button, ColumnFilter, EmptyState, FIELD_CLASS, Loading, StatusPill, useToast, type PillTone } from "@/shared/ui";

type Feedback = {
  id: number;
  page: string | null;
  body: string;
  createdAt: string;
  author: { id: number; name: string; organisation: string | null };
  handledAt: string | null;
  handledBy: string | null;
};

type Status = "new" | "handled";
const STATUS: Record<Status, { label: string; tone: PillTone }> = {
  new: { label: "À traiter", tone: "warning" },
  handled: { label: "Traité", tone: "success" },
};
const statusOf = (f: Feedback): Status => (f.handledAt ? "handled" : "new");

// Accents and case ignored, as the other searches
const fold = (text: string) => text.normalize("NFD").replace(/\p{Diacritic}/gu, "").toLowerCase();

export function FeedbackPanel({ readOnly }: { readOnly: boolean }) {
  const toast = useToast();
  const [rows, setRows] = useState<Feedback[] | null>(null);
  const [error, setError] = useState("");
  const [query, setQuery] = useState("");
  const [kept, setKept] = useState<Status[] | null>(null);
  const [busyId, setBusyId] = useState<number | null>(null);

  const load = useCallback(async () => {
    const result = await api<Feedback[]>("/admin/feedback");
    if (result.ok) setRows(result.data);
    else setError(errorMessage(result.error));
  }, []);
  useEffect(() => void load(), [load]);

  async function mark(f: Feedback, handled: boolean) {
    setBusyId(f.id);
    const result = await api(`/admin/feedback/${f.id}/handled`, { handled });
    setBusyId(null);
    if (!result.ok) return toast(errorMessage(result.error), "error");
    toast(handled ? "Avis marqué traité" : "Avis rouvert");
    void load();
  }

  const words = fold(query.trim());
  const searched = (rows ?? []).filter((f) => !words || fold(`${f.body} ${f.author.name} ${f.author.organisation ?? ""} ${f.page ?? ""}`).includes(words));
  const shown = searched.filter((f) => kept === null || kept.includes(statusOf(f)));
  const toDeal = (rows ?? []).filter((f) => !f.handledAt).length;

  if (!rows) return error ? <Alert>{error}</Alert> : <Loading />;
  if (rows.length === 0) return <EmptyState>Aucun avis pour l'instant. Chacun peut en envoyer un avec « Donner mon avis », dans la barre de navigation.</EmptyState>;

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
          <label className="relative min-w-0 sm:w-80">
            <span className="sr-only">Rechercher un avis</span>
            <IoSearchOutline className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-content-muted" aria-hidden />
            <input
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Texte, personne, organisation ou page…"
              autoComplete="off"
              className={`${FIELD_CLASS} pl-9`}
            />
          </label>
          <ColumnFilter
            column="le statut"
            label="Statut"
            options={(["new", "handled"] as Status[]).map((s) => ({ value: s, label: STATUS[s].label, count: searched.filter((f) => statusOf(f) === s).length }))}
            kept={kept}
            onChange={setKept}
          />
        </div>
        <span className="text-xs tabular-nums text-content-muted">
          {shown.length} avis · {toDeal} à traiter
        </span>
      </div>

      {shown.length === 0 ? (
        <EmptyState>Aucun avis pour cette recherche ou ce filtre.</EmptyState>
      ) : (
        <ul className="flex flex-col divide-y rounded-lg border bg-surface shadow-sm">
          {shown.map((f) => {
            const status = STATUS[statusOf(f)];
            return (
              <li key={f.id} className="flex flex-col gap-2 px-4 py-3">
                <div className="flex flex-col gap-2 sm:flex-row sm:items-start sm:justify-between">
                  <div className="flex min-w-0 flex-wrap items-baseline gap-x-2 gap-y-0.5 text-sm">
                    <span className="font-medium">{f.author.name}</span>
                    {f.author.organisation && <span className="text-content-secondary">{f.author.organisation}</span>}
                    <span className="font-mono text-xs tabular-nums text-content-muted">{parisTime(f.createdAt)}</span>
                    {f.page && (
                      <Link href={f.page} className="truncate text-xs text-bleu-atlantis hover:underline">
                        {f.page}
                      </Link>
                    )}
                  </div>
                  <div className="flex shrink-0 items-center gap-2">
                    <StatusPill tone={status.tone}>{status.label}</StatusPill>
                    {!readOnly && (
                      <Button size="sm" variant="outlined" busy={busyId === f.id} disabled={busyId !== null} onClick={() => void mark(f, !f.handledAt)}>
                        {f.handledAt ? "Rouvrir" : "Marquer traité"}
                      </Button>
                    )}
                  </div>
                </div>
                <p className="whitespace-pre-wrap text-sm [overflow-wrap:anywhere]">{f.body}</p>
                {f.handledAt && (
                  <p className="text-xs text-content-muted">
                    Traité le {parisTime(f.handledAt)}
                    {f.handledBy ? ` par ${f.handledBy}` : ""}
                  </p>
                )}
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
