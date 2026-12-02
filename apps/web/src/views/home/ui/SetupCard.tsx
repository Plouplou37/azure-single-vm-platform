// The administrators' home: what is still to set up, each point leading to the admin page that
// settles it. The funds in no range first, then the ranges (management company, lead managers,
// linked organisations where nobody follows them), then the accounts not activated yet.
import Link from "next/link";
import type { ReactNode } from "react";
import { IoArrowForward, IoChevronForward } from "react-icons/io5";
import { LINK_LABEL } from "@/entities/fund";
import { parisTime } from "@/shared/lib";
import { Alert, Card, EmptyState, StatusPill } from "@/shared/ui";
import { setupCount, type SetupChecks } from "../model/setup";

function Group({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="flex flex-col gap-1">
      <h3 className="eyebrow">{title}</h3>
      <ul className="divide-y divide-border/60">{children}</ul>
    </section>
  );
}

// One point: the whole line is clickable, the link covers it
function Point({ href, title, aside, children }: { href: string; title: string; aside?: ReactNode; children: ReactNode }) {
  return (
    <li className="relative flex items-start justify-between gap-3 py-2.5">
      <div className="min-w-0">
        <Link href={href} className="block truncate font-medium after:absolute after:inset-0 hover:text-bleu-atlantis">
          {title}
        </Link>
        <div className="text-xs text-content-secondary">{children}</div>
      </div>
      <span className="flex shrink-0 items-center gap-2">
        {aside}
        <IoChevronForward className="h-4 w-4 text-content-muted" aria-hidden />
      </span>
    </li>
  );
}

export function SetupCard({ setup }: { setup: SetupChecks | null }) {
  return (
    <Card
      title="À paramétrer"
      action={
        <Link href="/admin" className="inline-flex items-center gap-1 text-xs font-medium text-bleu-atlantis hover:underline">
          Administration <IoArrowForward className="h-3.5 w-3.5" aria-hidden />
        </Link>
      }
    >
      {!setup ? (
        <Alert>Point indisponible pour l'instant : réessayez dans un instant.</Alert>
      ) : setupCount(setup) === 0 ? (
        <EmptyState>
          Tout est en place : chaque gamme a sa société de gestion et ses gérants principaux, et chaque organisation reliée a quelqu'un qui la
          suit.
        </EmptyState>
      ) : (
        <div className="flex flex-col gap-4">
          {setup.fundsWithoutRange.length > 0 && (
            <Group title="Fonds sans gamme">
              {setup.fundsWithoutRange.map((f) => (
                <Point key={f.id} href={`/admin?fonds=${f.id}`} title={f.name}>
                  Mettez-le dans une gamme : personne ne le voit en dehors des administrateurs.
                </Point>
              ))}
            </Group>
          )}
          {setup.ranges.length > 0 && (
            <Group title="Gammes">
              {setup.ranges.map((f) => (
                <Point key={f.id} href={`/admin?gamme=${f.id}`} title={f.name}>
                  <ul>
                    {f.noManager && <li>Aucune société de gestion reliée en gestion</li>}
                    {f.noLead && <li>Pas de gérant principal</li>}
                    {f.unfollowed.map((o) => (
                      <li key={o.id}>
                        Personne ne la suit chez {o.name} ({LINK_LABEL[o.side].toLowerCase()})
                      </li>
                    ))}
                  </ul>
                </Point>
              ))}
            </Group>
          )}
          {setup.accounts.length > 0 && (
            <Group title="Comptes pas encore activés">
              {setup.accounts.map((a) => (
                <Point
                  key={a.id}
                  href={`/admin?compte=${a.id}`}
                  title={a.name || a.email}
                  aside={a.linkExpired ? <StatusPill tone="warning">Lien expiré</StatusPill> : <StatusPill tone="neutral">Invité</StatusPill>}
                >
                  {[a.name ? a.email : null, a.organisation, `créé le ${parisTime(a.invitedAt)}`].filter(Boolean).join(" · ")}
                </Point>
              ))}
            </Group>
          )}
        </div>
      )}
    </Card>
  );
}
