// The latest conseils closed: their verdict, when they were sent and closed
import Link from "next/link";
import { IoArrowForward } from "react-icons/io5";
import { fundsLabel, OUTCOME_LABEL, OUTCOME_TONE, type RequestSummary } from "@/entities/request";
import { parisDate } from "@/shared/lib";
import { Card, EmptyState, StatusPill } from "@/shared/ui";

export function ClosedCard({ rows }: { rows: RequestSummary[] | null }) {
  return (
    <Card
      title="Derniers conseils clôturés"
      action={
        <Link href="/conseils" className="inline-flex items-center gap-1 text-xs font-medium text-bleu-atlantis hover:underline">
          Tous les conseils <IoArrowForward className="h-3.5 w-3.5" aria-hidden />
        </Link>
      }
    >
      {rows === null ? (
        <EmptyState>Conseils indisponibles pour l'instant.</EmptyState>
      ) : rows.length === 0 ? (
        <EmptyState>Aucun conseil clôturé pour l'instant.</EmptyState>
      ) : (
        <ul className="-my-2 divide-y divide-border/60">
          {rows.map((r) => (
            <li key={r.id} className="relative flex items-start justify-between gap-3 py-2.5">
              <div className="min-w-0">
                {/* The whole line is clickable: the link covers it */}
                <Link href={`/conseils/${r.id}`} className="block truncate font-medium after:absolute after:inset-0 hover:text-bleu-atlantis">
                  {r.subject}
                </Link>
                <p className="truncate text-xs text-content-secondary">
                  {[fundsLabel(r), r.reference].filter(Boolean).join(" · ")}
                </p>
                <p className="text-xs text-content-secondary tabular-nums">
                  Envoyé le {parisDate(r.submittedAt)} · clôturé le {parisDate(r.closedAt ?? r.updatedAt)}
                </p>
              </div>
              <span className="shrink-0">
                {r.outcome ? <StatusPill tone={OUTCOME_TONE[r.outcome]}>{OUTCOME_LABEL[r.outcome]}</StatusPill> : <StatusPill tone="neutral">Clôturé</StatusPill>}
              </span>
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
}
