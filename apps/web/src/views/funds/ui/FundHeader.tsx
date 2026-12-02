// The top of a fund's pages, over the whole width: the user's place on it, its range, its name; on phones, the
// way back to the list before it (not for someone who follows only this fund: « Fonds » would bring
// them back here). In the margin's tools: « + » for a new conseil on it (an adviser who may write).
// Then, at the top of the middle column, its tabs.
import { FundRolePill, type FundDetail } from "@/entities/fund";
import { AddTool, BackLink, LinkTabs, MarginTools, StatusPill } from "@/shared/ui";

export function FundHeader({ fund, backToList }: { fund: FundDetail; backToList: boolean }) {
  const canAsk = fund.active && fund.side === "adviser" && fund.level === "contributor";
  return (
    <header className="flex flex-col gap-2">
      {canAsk && (
        <MarginTools>
          <AddTool href={`/conseils/nouvelle?fonds=${fund.id}`} label="Nouveau conseil" />
        </MarginTools>
      )}
      <div className="flex flex-wrap items-center gap-2 text-xs text-content-secondary">
        <FundRolePill fund={fund} />
        {fund.range && <span>Gamme {fund.range.name}</span>}
        {!fund.active && <StatusPill tone="neutral">Désactivé</StatusPill>}
      </div>
      {/* Phones and tablets, with no margin: the arrow before the name, the « + » at the right */}
      <div className="flex items-center gap-1">
        {backToList && <BackLink href="/fonds" label="Tous les fonds" className="-ml-2 lg:hidden" />}
        <h1 className="min-w-0 flex-1 break-words text-xl font-medium tracking-tight sm:text-2xl">{fund.name}</h1>
        {canAsk && <AddTool href={`/conseils/nouvelle?fonds=${fund.id}`} label="Nouveau conseil" className="lg:hidden" />}
      </div>
    </header>
  );
}

export function FundSectionTabs({ fund }: { fund: FundDetail }) {
  const base = `/fonds/${fund.id}`;
  return (
    <LinkTabs
      label={`Sections du fonds ${fund.name}`}
      tabs={[
        { href: base, label: "Vue d'ensemble", exact: true },
        { href: `${base}/conseils`, label: "Conseils" },
        { href: `${base}/documents`, label: "Documents officiels" },
        { href: `${base}/communications`, label: "Communications" },
        { href: `${base}/pieces-jointes`, label: "Pièces jointes" },
      ]}
    />
  );
}
