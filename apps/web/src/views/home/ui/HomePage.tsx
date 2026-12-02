import Link from "next/link";
import { IoArrowForward } from "react-icons/io5";
import { PublicationCard, type PublicationSummary } from "@/entities/publication";
import type { RequestSummary } from "@/entities/request";
import { getMe } from "@/entities/user/server";
import { apiGet } from "@/shared/api/server";
import { BigAction, EmptyState, SectionTitle } from "@/shared/ui";
import { parisToday, silentFunds, todoGroups, type FundActivity, type LatestPublication } from "../model/overview";
import { setupCount, type SetupChecks } from "../model/setup";
import { ClosedCard } from "./ClosedCard";
import { PublishingCard } from "./PublishingCard";
import { SetupCard } from "./SetupCard";
import { TodoCard } from "./TodoCard";

// Home, over the whole width of the screen.
// At the top, the greeting and the app's main action, in large: « Nouvelle publication » for those
// allowed to publish, « Nouveau conseil » for the advisers.
// Left (two thirds): « À traiter », the conseils waiting for the user by what they have to do, the
// alerts and each fund's figures; then the latest conseils closed. For an administrator, who acts
// in no fund, what is still to set up instead.
// Right (one third): the latest publications in one column; for the managers, the last
// publication of each type instead. On phones the columns stack, in that order.

const TODO_FETCHED = 50;
const CLOSED_SHOWN = 6;
const PUBLICATIONS_SHOWN = 4;

export async function HomePage() {
  const me = await getMe();
  const isAdmin = Boolean(me?.isAdmin);
  const isAuditor = Boolean(me?.isAuditor);
  const inFunds = !isAdmin && !isAuditor; // administrators and auditors follow no range

  const [funds, todo, closed, setup] = await Promise.all([
    inFunds ? apiGet<FundActivity[]>("/funds/activity") : null,
    inFunds ? apiGet<{ rows: RequestSummary[]; more: boolean }>(`/requests?todo=1&limit=${TODO_FETCHED}`) : null,
    isAdmin ? null : apiGet<{ rows: RequestSummary[]; more: boolean }>(`/requests?status=closed&limit=${CLOSED_SHOWN}`),
    isAdmin ? apiGet<SetupChecks>("/admin/setup") : null,
  ]);
  const isManager = (funds ?? []).some((f) => f.side === "manager");
  const canAsk = (funds ?? []).some((f) => f.side === "adviser");
  const canPublish = Boolean(me?.canPublish);

  // Managers: what they published, by type; the others: the feed
  const [latest, feed] = await Promise.all([
    isManager ? apiGet<LatestPublication[]>("/publications/latest") : null,
    isManager ? null : apiGet<{ rows: PublicationSummary[]; more: boolean }>(`/publications?limit=${PUBLICATIONS_SHOWN}`),
  ]);

  const now = new Date();
  const groups = todo ? todoGroups(todo.rows) : null;
  const silent = silentFunds(funds ?? [], now);
  const firstName = (me?.name || me?.email || "").split(/[ @]/)[0];
  const waiting = groups?.reduce((n, g) => n + g.rows.length, 0) ?? 0;
  const toSetUp = setup ? setupCount(setup) : 0;

  let summary = "";
  if (isAdmin) summary = !setup ? "" : toSetUp === 0 ? "Rien à paramétrer pour l'instant." : `${toSetUp} point${toSetUp > 1 ? "s" : ""} à paramétrer.`;
  else if (inFunds) {
    summary = waiting === 0 ? "Rien ne vous attend pour l'instant." : `${waiting}${todo?.more ? "+" : ""} conseil${waiting > 1 ? "s" : ""} à traiter.`;
    if (silent.length) summary += ` ${silent.length} alerte${silent.length > 1 ? "s" : ""}.`;
  }

  return (
    <div className="flex flex-col gap-5 sm:gap-6">
      <header className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div className="min-w-0">
          <h1 className="text-xl font-medium tracking-tight sm:text-2xl">Bonjour {firstName}</h1>
          {summary && <p className="mt-1 text-sm text-content-secondary">{summary}</p>}
        </div>
        {(canPublish || canAsk) && (
          <div className="flex flex-col gap-3 sm:shrink-0 sm:flex-row">
            {canPublish && <BigAction href="/publications/nouvelle">Nouvelle publication</BigAction>}
            {canAsk && <BigAction href="/conseils/nouvelle">Nouveau conseil</BigAction>}
          </div>
        )}
      </header>

      <div className="grid grid-cols-1 gap-5 lg:grid-cols-3 lg:items-start sm:gap-6">
        <div className="flex min-w-0 flex-col gap-5 sm:gap-6 lg:col-span-2">
          {isAdmin ? (
            <SetupCard setup={setup} />
          ) : (
            <>
              {inFunds && <TodoCard groups={groups} silent={silent} funds={funds} now={now} today={parisToday(now)} />}
              <ClosedCard rows={closed?.rows ?? null} />
            </>
          )}
        </div>

        {isManager ? (
          <PublishingCard latest={latest} now={now} />
        ) : (
          // The latest publications, the unread ones marked: a grey panel, as the sibling app's dashboard column
          <section className="flex min-w-0 flex-col gap-4 rounded-lg bg-surface-bg p-4 sm:p-5">
            <SectionTitle
              title="Publications"
              action={
                <Link href="/publications" className="inline-flex items-center gap-1 text-xs font-medium text-bleu-atlantis hover:underline">
                  Toutes <IoArrowForward className="h-3.5 w-3.5" aria-hidden />
                </Link>
              }
            />
            {!feed?.rows.length ? (
              <EmptyState>Les lettres, notes et actualités publiées par les gérants apparaîtront ici.</EmptyState>
            ) : (
              <ul className="flex flex-col gap-3">
                {feed.rows.map((p) => (
                  <li key={p.id}>
                    <PublicationCard publication={p} compact />
                  </li>
                ))}
              </ul>
            )}
          </section>
        )}
      </div>
    </div>
  );
}
