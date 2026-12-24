// The people who follow a fund, in two columns: the managers (lead managers first, with a star)
// and the advisers by organisation. Each with the two first letters of their name in a round
// badge, navy on the manager side, blue on the adviser side. On the fund's overview and beside a
// conseil.
// stacked: the two columns one under the other (a narrow column); otherwise side by side from sm up.
import type { ReactNode } from "react";
import { IoStar } from "react-icons/io5";
import { byOrganisation, LEVEL_LABEL, personName, splitMembers, type FundMember } from "../model/types";

function initials(m: FundMember): string {
  const words = personName(m).split(/[\s@._-]+/).filter(Boolean);
  return ((words[0]?.[0] ?? "") + (words[1]?.[0] ?? "")).toUpperCase() || "?";
}

function Person({ member, detail }: { member: FundMember; detail: string | null }) {
  const more = [detail, member.level === "reader" ? LEVEL_LABEL.reader : null].filter(Boolean).join(" · ");
  return (
    <li className="flex items-center gap-3 py-1.5">
      <span
        aria-hidden
        className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-xs font-medium ${
          member.side === "manager" ? "bg-primary-dark text-white" : "bg-bleu-atlantis/15 text-bleu-atlantis"
        }`}
      >
        {initials(member)}
      </span>
      <span className="min-w-0 flex-1">
        <span className="flex items-center gap-1.5">
          <span className="truncate text-sm font-medium">{personName(member)}</span>
          {member.lead && (
            <span title="Gérant principal" className="shrink-0">
              <IoStar className="h-3.5 w-3.5 text-theme-warning" aria-hidden />
              <span className="sr-only">Gérant principal</span>
            </span>
          )}
        </span>
        {more && <span className="block truncate text-xs text-content-secondary">{more}</span>}
      </span>
    </li>
  );
}

function Column({ title, count, children }: { title: string; count: number; children: ReactNode }) {
  return (
    <section className="flex min-w-0 flex-col gap-1">
      <h3 className="eyebrow flex items-baseline gap-2">
        {title}
        <span className="tabular-nums text-content-muted">{count}</span>
      </h3>
      {count === 0 ? <p className="text-sm text-content-muted">Aucun</p> : children}
    </section>
  );
}

export function FundTeam({ members, stacked = false }: { members: FundMember[]; stacked?: boolean }) {
  const { managers, advisers } = splitMembers(members);
  return (
    <div className={stacked ? "flex flex-col gap-4" : "grid gap-6 sm:grid-cols-2 sm:gap-0 sm:divide-x sm:divide-border/60"}>
      <div className={stacked ? "" : "sm:pr-5"}>
        <Column title="Gérants" count={managers.length}>
          <ul className="flex flex-col">
            {managers.map((m) => (
              <Person key={m.id} member={m} detail={m.organisation} />
            ))}
          </ul>
        </Column>
      </div>
      <div className={stacked ? "" : "sm:pl-5"}>
        <Column title="Conseillers" count={advisers.length}>
          {byOrganisation(advisers).map((g) => (
            <div key={g.organisation} className="flex flex-col">
              <p className="pt-1 text-xs font-medium text-content-secondary">{g.organisation}</p>
              <ul className="flex flex-col">
                {g.members.map((m) => (
                  <Person key={m.id} member={m} detail={m.email} />
                ))}
              </ul>
            </div>
          ))}
        </Column>
      </div>
    </div>
  );
}
