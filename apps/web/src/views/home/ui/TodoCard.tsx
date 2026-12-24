// « À traiter », the heart of the home page: the conseils waiting for the user, by what they have
// to do; the alerts (funds without a conseil for a while); the figures of each fund over 12 months.
// Those figures: conseils sent, in progress and the last one for everyone; accepted, refused and the
// refusal rate only for those who manage one of the funds.
import Link from "next/link";
import type { ReactNode } from "react";
import { IoAlertCircleOutline, IoArrowForward, IoChevronForward } from "react-icons/io5";
import { fundsLabel, personName, type RequestSummary } from "@/entities/request";
import { frenchDay, parisDate } from "@/shared/lib";
import { Card, EmptyState, StatusPill, Table, TBody, Td, Th, THead, Tr } from "@/shared/ui";
import { daysSince, overdue, refusalRate, WAITING_DAYS, type FundActivity, type TodoGroup } from "../model/overview";

const SHOWN = 5; // conseils a group

function Group({ title, count, children }: { title: string; count?: number; children: ReactNode }) {
  return (
    <section className="flex min-w-0 flex-col gap-1">
      <h3 className="eyebrow flex items-center gap-2">
        {title}
        {count !== undefined && <span className="rounded-full bg-primary-dark px-1.5 text-[11px] font-medium leading-5 text-white tabular-nums">{count}</span>}
      </h3>
      <ul className="divide-y divide-border/60">{children}</ul>
    </section>
  );
}

function TodoRow({ r, now, today }: { r: RequestSummary; now: Date; today: string }) {
  const waiting = r.status === "draft" ? 0 : daysSince(r.updatedAt, now);
  const detail = [fundsLabel(r), r.reference, r.status === "in_progress" && r.assignee ? `pris par ${personName(r.assignee)}` : null].filter(Boolean).join(" · ");
  return (
    <li className="relative flex items-start justify-between gap-3 py-2.5">
      <div className="min-w-0">
        {/* The whole line is clickable: the link covers it */}
        <Link href={`/conseils/${r.id}`} className="block truncate font-medium after:absolute after:inset-0 hover:text-bleu-atlantis">
          {r.subject || "Sans objet"}
        </Link>
        <p className="truncate text-xs text-content-secondary">{detail}</p>
      </div>
      <span className="flex shrink-0 flex-wrap items-center justify-end gap-1">
        {r.urgency === "high" && <StatusPill tone="error">Urgent</StatusPill>}
        {overdue(r, today) && <StatusPill tone="warning">Souhaité le {frenchDay(r.desiredOn)}</StatusPill>}
        {waiting >= WAITING_DAYS && <StatusPill tone="warning">Depuis {waiting} j</StatusPill>}
        <IoChevronForward className="h-4 w-4 text-content-muted" aria-hidden />
      </span>
    </li>
  );
}

export function TodoCard({
  groups,
  silent,
  funds,
  now,
  today,
}: {
  groups: TodoGroup[] | null;
  silent: { fund: FundActivity; days: number | null }[];
  funds: FundActivity[] | null;
  now: Date;
  today: string;
}) {
  const managerFigures = (funds ?? []).some((f) => f.side === "manager");
  return (
    <Card
      rail
      title="À traiter"
      action={
        <Link href="/conseils" className="inline-flex items-center gap-1 text-xs font-medium text-bleu-atlantis hover:underline">
          Tous les conseils <IoArrowForward className="h-3.5 w-3.5" aria-hidden />
        </Link>
      }
    >
      <div className="grid gap-6 xl:grid-cols-5">
        <div className="flex min-w-0 flex-col gap-5 xl:col-span-3">
          {groups === null ? (
            <EmptyState>Conseils indisponibles pour l'instant.</EmptyState>
          ) : groups.length === 0 ? (
            <EmptyState>Aucun conseil n'attend votre action.</EmptyState>
          ) : (
            groups.map((g) => (
              <Group key={g.key} title={g.title} count={g.rows.length}>
                {g.rows.slice(0, SHOWN).map((r) => (
                  <TodoRow key={r.id} r={r} now={now} today={today} />
                ))}
                {g.rows.length > SHOWN && (
                  <li className="py-2 text-center">
                    <Link href="/conseils" className="text-xs font-medium text-bleu-atlantis hover:underline">
                      {g.rows.length - SHOWN} de plus
                    </Link>
                  </li>
                )}
              </Group>
            ))
          )}
        </div>

        <div className="flex min-w-0 flex-col gap-1 xl:col-span-2">
          <Group title="Alertes" count={silent.length || undefined}>
            {silent.length === 0 ? (
              <li className="py-2.5 text-sm text-content-muted">Aucune alerte.</li>
            ) : (
              silent.map(({ fund, days }) => (
                <li key={fund.id} className="relative flex items-start gap-2 py-2.5">
                  <IoAlertCircleOutline className="mt-0.5 h-4 w-4 shrink-0 text-theme-warning" aria-hidden />
                  <div className="min-w-0">
                    <Link href={`/fonds/${fund.id}`} className="block truncate font-medium after:absolute after:inset-0 hover:text-bleu-atlantis">
                      {fund.name}
                    </Link>
                    <p className="text-xs text-content-secondary">
                      {days === null ? "Aucun conseil pour l'instant" : `Aucun conseil depuis ${days} jours (${parisDate(fund.lastSentAt)})`}
                    </p>
                  </div>
                </li>
              ))
            )}
          </Group>
        </div>
      </div>

      {funds && funds.length > 0 && (
        <section className="flex flex-col gap-2">
          <h3 className="eyebrow">Conseils par fonds · 12 mois</h3>
          <Table caption="Conseils par fonds sur 12 mois">
            <THead>
              <Th>Fonds</Th>
              <Th className="text-right">Conseils</Th>
              <Th className="text-right">En cours</Th>
              {managerFigures && (
                <>
                  <Th className="text-right">Acceptés</Th>
                  <Th className="text-right">Refusés</Th>
                  <Th className="text-right">Taux de refus</Th>
                </>
              )}
              <Th className="text-right">Dernier conseil</Th>
            </THead>
            <TBody>
              {funds.map((f) => {
                const rate = refusalRate(f);
                return (
                  <Tr key={f.id}>
                    <Td main>
                      <Link href={`/fonds/${f.id}`} className="font-medium hover:text-bleu-atlantis">
                        {f.name}
                      </Link>
                    </Td>
                    <Td label="Conseils" className="tabular-nums md:text-right">{f.sent}</Td>
                    <Td label="En cours" className="tabular-nums md:text-right">{f.openRequests}</Td>
                    {managerFigures && (
                      <>
                        <Td label="Acceptés" className="tabular-nums md:text-right">{f.accepted}</Td>
                        <Td label="Refusés" className={`tabular-nums md:text-right ${f.refused > 0 ? "text-theme-error" : ""}`}>{f.refused}</Td>
                        <Td label="Taux de refus" className="tabular-nums md:text-right">{rate === null ? "—" : `${rate} %`}</Td>
                      </>
                    )}
                    <Td label="Dernier conseil" className="tabular-nums md:text-right">
                      {parisDate(f.lastSentAt, "Aucun")}
                    </Td>
                  </Tr>
                );
              })}
            </TBody>
          </Table>
        </section>
      )}
    </Card>
  );
}
