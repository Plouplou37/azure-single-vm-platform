// A fund at a glance: its activity (with the way to each tab, and when it last moved), the people
// who follow it in two columns (the managers, lead managers first; the advisers, by organisation),
// its profile, its share classes and its contacts. From lg up the side column holds the profile,
// the share classes and the contacts.
import Link from "next/link";
import type { ReactNode } from "react";
import { IoCallOutline, IoMailOutline } from "react-icons/io5";
import { FundTeam, personName, ShareClassList, type FundDetail } from "@/entities/fund";
import type { User } from "@/entities/user";
import { parisTime } from "@/shared/lib";
import { Card, Note } from "@/shared/ui";

function Figure({ label, value, href }: { label: string; value: ReactNode; href?: string }) {
  const content = (
    <>
      <span className="text-xs leading-tight text-content-secondary">{label}</span>
      <span className="text-lg font-medium tabular-nums">{value}</span>
    </>
  );
  return href ? (
    <Link href={href} className="flex flex-col gap-0.5 rounded-md border bg-surface px-3 py-2.5 transition-colors hover:border-bleu-atlantis/60">
      {content}
    </Link>
  ) : (
    <div className="flex flex-col gap-0.5 rounded-md border bg-surface px-3 py-2.5">{content}</div>
  );
}

export function FundOverview({ fund, user }: { fund: FundDetail; user: User }) {
  const base = `/fonds/${fund.id}`;

  return (
    <div className="grid gap-5 lg:grid-cols-[minmax(0,2fr)_minmax(0,1fr)] lg:items-start">
      <div className="flex min-w-0 flex-col gap-5">
        <Card
          title="Activité"
          rail
          action={
            <span className="flex items-center gap-3">
              <span className="whitespace-nowrap text-xs text-content-muted">
                Dernière activité <span className="font-mono tabular-nums">{parisTime(fund.activity.lastActivityAt, "—")}</span>
              </span>
            </span>
          }
        >
          <div className="grid gap-3 sm:grid-cols-3">
            <Figure label="Conseils ouverts" value={fund.activity.openRequests} href={`${base}/conseils`} />
            <Figure label="Documents officiels" value={fund.activity.officialDocuments} href={`${base}/documents`} />
            <Figure label="Publications" value={fund.activity.publications} href={`${base}/communications`} />
          </div>
        </Card>

        <Card title="Équipe">
          <FundTeam members={fund.members} />
        </Card>
      </div>

      <aside className="flex min-w-0 flex-col gap-5">
        <Card title="Fiche">
          <dl className="grid grid-cols-2 gap-x-4 gap-y-3 text-sm lg:grid-cols-1">
            <div className="flex flex-col gap-0.5">
              <dt className="eyebrow">{fund.leadManagers.length > 1 ? "Gérants principaux" : "Gérant principal"}</dt>
              <dd className="break-words">{fund.leadManagers.length ? fund.leadManagers.map(personName).join(", ") : "—"}</dd>
            </div>
            <div className="flex flex-col gap-0.5">
              <dt className="eyebrow">Statut</dt>
              <dd>{fund.active ? "Actif" : "Désactivé"}</dd>
            </div>
          </dl>
          {user.isAdmin && (
            <Link href={`/admin?fonds=${fund.id}`} className="text-link self-start text-sm">
              Modifier la fiche et les organisations
            </Link>
          )}
        </Card>

        <Card title="Parts">
          {fund.shareClasses.length === 0 ? <Note>Aucune part renseignée.</Note> : <ShareClassList shareClasses={fund.shareClasses} />}
        </Card>

        <Card title="Contacts">
          {fund.contacts.length === 0 ? (
            <Note>Aucun contact renseigné.</Note>
          ) : (
            <ul className="-my-2 divide-y divide-border/60">
              {fund.contacts.map((c) => (
                <li key={c.id} className="flex flex-col gap-1 py-2.5 text-sm">
                  <p className="font-medium">
                    {c.name}
                    {c.role && <span className="block text-xs font-normal text-content-secondary">{c.role}</span>}
                  </p>
                  {c.email && (
                    <a href={`mailto:${c.email}`} className="text-link inline-flex min-h-8 items-center gap-1.5 self-start break-all text-xs">
                      <IoMailOutline className="h-4 w-4 shrink-0" aria-hidden />
                      {c.email}
                    </a>
                  )}
                  {c.phone && (
                    <a href={`tel:${c.phone.replace(/[^0-9+]/g, "")}`} className="text-link inline-flex min-h-8 items-center gap-1.5 self-start text-xs">
                      <IoCallOutline className="h-4 w-4 shrink-0" aria-hidden />
                      {c.phone}
                    </a>
                  )}
                </li>
              ))}
            </ul>
          )}
        </Card>
      </aside>
    </div>
  );
}
