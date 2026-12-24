// One publication in a mosaic (the feed, the home page): at the top its first photo (`cover`, given
// by the page: entities do not import each other), or else a band in the colour and with the icon
// of its type, to tell a letter from a regulatory notice at a glance; then its date, its title, the
// start of its text, who it is for. Unread: a blue dot and the title in bold. The whole tile is a
// link to it. compact: the home page's shorter version.
import Link from "next/link";
import type { ReactNode } from "react";
import type { IconType } from "react-icons";
import {
  IoBulbOutline,
  IoChatboxEllipsesOutline,
  IoDocumentTextOutline,
  IoMailOpenOutline,
  IoNewspaperOutline,
  IoShieldCheckmarkOutline,
  IoTrendingUpOutline,
} from "react-icons/io5";
import { frenchDate } from "../model/date";
import { audienceText, CATEGORY_LABEL, type Category, type PublicationSummary } from "../model/types";
import { StatusPill } from "@/shared/ui";

// band: the tinted background; ink: the icon and the type's name
const LOOK: Record<Category, { icon: IconType; band: string; ink: string }> = {
  investment_letter: { icon: IoMailOpenOutline, band: "bg-bleu/10", ink: "text-bleu" },
  market_summary: { icon: IoTrendingUpOutline, band: "bg-bleu-atlantis/10", ink: "text-bleu-atlantis" },
  management_comment: { icon: IoChatboxEllipsesOutline, band: "bg-bleu-lapis/10", ink: "text-bleu-lapis" },
  convictions: { icon: IoBulbOutline, band: "bg-accent-gold/15", ink: "text-accent-gold" },
  regulatory: { icon: IoShieldCheckmarkOutline, band: "bg-theme-error/10", ink: "text-theme-error" },
  fund_news: { icon: IoNewspaperOutline, band: "bg-accent-green/15", ink: "text-accent-green" },
  note: { icon: IoDocumentTextOutline, band: "bg-bleu-fumee/20", ink: "text-bleu-fumee" },
};

export function PublicationCard({ publication: p, compact = false, cover }: { publication: PublicationSummary; compact?: boolean; cover?: ReactNode }) {
  const unread = p.read === false;
  const look = LOOK[p.category] ?? LOOK.note;
  const Icon = look.icon;
  const dot = unread && <span className="pointer-events-none absolute right-3 top-3 z-10 h-2.5 w-2.5 rounded-full bg-bleu-atlantis ring-2 ring-surface" title="Non lue" aria-hidden />;
  return (
    <article className="group relative flex h-full min-w-0 flex-col overflow-hidden rounded-lg border bg-surface shadow-sm transition-colors hover:border-bleu-atlantis/60">
      {cover ? (
        // Its first photo, the type on it
        <div className="relative h-44">
          {cover}
          <span className={`pointer-events-none absolute bottom-2 left-2 z-10 flex max-w-[70%] items-center gap-1.5 rounded-md bg-surface/90 px-2 py-1 text-[11px] font-medium uppercase tracking-[0.06em] ${look.ink}`}>
            <Icon className="h-4 w-4 shrink-0" aria-hidden />
            <span className="truncate">{CATEGORY_LABEL[p.category] ?? p.category}</span>
          </span>
          {dot}
        </div>
      ) : (
        // The type at a glance: its colour, its icon, its name; a larger faint icon for the texture
        <div className={`relative flex items-end overflow-hidden px-4 pb-3 ${compact ? "h-20" : "h-28"} ${look.band}`}>
          <Icon className={`absolute -bottom-5 -right-4 opacity-10 ${compact ? "h-24 w-24" : "h-32 w-32"} ${look.ink}`} aria-hidden />
          <span className={`relative z-10 flex min-w-0 items-center gap-2 text-xs font-medium uppercase ${compact ? "tracking-normal" : "tracking-[0.08em]"} ${look.ink}`}>
            <Icon className="h-5 w-5 shrink-0" aria-hidden />
            <span className="truncate">{CATEGORY_LABEL[p.category] ?? p.category}</span>
          </span>
          {dot}
        </div>
      )}

      <div className="flex flex-1 flex-col gap-1.5 p-4">
        <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-content-secondary">
          <span className="tabular-nums">{frenchDate(p.publishedAt)}</span>
          {unread && <span className="sr-only">Non lue</span>}
          {p.correctsId !== null && <StatusPill tone="warning">Rectificatif</StatusPill>}
          {p.corrected && <StatusPill tone="warning">Rectifiée</StatusPill>}
        </div>
        <h3 className={`line-clamp-2 break-words text-base ${unread ? "font-semibold" : "font-medium"}`}>
          {/* The whole tile is clickable: the link covers it */}
          <Link href={`/publications/${p.id}`} className="after:absolute after:inset-0 group-hover:text-bleu-atlantis">
            {p.title}
          </Link>
        </h3>
        <p className={`whitespace-pre-line break-words text-sm text-content-secondary ${compact ? "line-clamp-2" : cover ? "line-clamp-3" : "line-clamp-5"}`}>{p.summary}</p>
        {!compact && p.target !== "all" && <p className="mt-auto truncate pt-1 text-xs text-content-muted">Pour : {audienceText(p)}</p>}
      </div>
    </article>
  );
}
