"use client";
// The people of one organisation on one fund (docs/roles-and-rights.md): a box to tick for those
// who follow it, and on the manager side a star for its lead managers (« gérants principaux »,
// MAX_LEADS at most). The caller (the administration) sends the changes to the API: this only
// displays and reports the clicks.
import { IoStar, IoStarOutline } from "react-icons/io5";
import { frenchDay } from "@/shared/lib";
import { EmptyState, StatusPill } from "@/shared/ui";
import { MAX_LEADS, type Side } from "../model/types";

export type FollowerRow = {
  userId: number;
  name: string;
  email: string;
  active: boolean;
  following: boolean;
  lead: boolean;
  startsOn?: string | null; // later than today: follows the fund from that day
  endsOn?: string | null; // an end set before the organisations were linked
};

export function FollowerList({
  people,
  side,
  today,
  readOnly,
  busy,
  onFollow,
  onLead,
}: {
  people: FollowerRow[];
  side: Side;
  today: string;
  readOnly: boolean;
  busy: boolean;
  onFollow: (person: FollowerRow, follow: boolean) => void;
  onLead?: (person: FollowerRow, lead: boolean) => void; // only where the lead managers may be chosen
}) {
  // A deactivated account has left: deactivating it ended its funds. Still listed only if it follows
  // this fund anyway (deactivated before that rule), so that it can be unticked and lose its star.
  const shown = people.filter((p) => p.active || p.following);
  if (shown.length === 0) return <EmptyState>Aucun compte actif dans cette organisation.</EmptyState>;
  const leads = shown.filter((p) => p.lead).length;
  return (
    <div className="flex flex-col gap-2">
      <ul className="-my-1 divide-y divide-border/60">
        {shown.map((p) => {
          const canLead = side === "manager" && p.following && !readOnly && onLead !== undefined;
          const full = !p.lead && leads >= MAX_LEADS;
          return (
            <li key={p.userId} className="flex items-center justify-between gap-3 py-2">
              <label className={`flex min-w-0 flex-1 items-center gap-2.5 text-sm ${readOnly || busy ? "" : "cursor-pointer"}`}>
                <input
                  type="checkbox"
                  checked={p.following}
                  disabled={readOnly || busy || (!p.following && !p.active)}
                  onChange={(e) => onFollow(p, e.target.checked)}
                  aria-label={`${p.email} suit le fonds`}
                  className="h-4 w-4 shrink-0 accent-bleu-atlantis"
                />
                <span className="min-w-0">
                  <span className="flex flex-wrap items-center gap-1.5">
                    <span className={`truncate ${p.following ? "font-medium" : "text-content-secondary"}`}>{p.name || p.email}</span>
                    {!p.active && <StatusPill tone="neutral">Désactivé</StatusPill>}
                  </span>
                  <span className="block truncate text-xs text-content-secondary">
                    {p.name ? p.email : ""}
                    {p.following && p.startsOn && p.startsOn > today ? ` · à partir du ${frenchDay(p.startsOn)}` : ""}
                    {p.following && p.endsOn ? ` · jusqu'au ${frenchDay(p.endsOn)}` : ""}
                  </span>
                </span>
              </label>
              {side === "manager" && p.following && (
                <button
                  type="button"
                  disabled={!canLead || busy || full}
                  onClick={() => onLead?.(p, !p.lead)}
                  title={p.lead ? "Gérant principal" : full ? `Deux gérants principaux au plus : retirez d'abord l'étoile d'un autre` : "Nommer gérant principal"}
                  aria-label={p.lead ? `${p.email} est gérant principal` : `Nommer ${p.email} gérant principal`}
                  aria-pressed={p.lead}
                  className="inline-flex min-h-8 shrink-0 items-center gap-1 rounded-md px-1.5 text-xs text-content-secondary enabled:hover:bg-surface-hover disabled:cursor-default"
                >
                  {p.lead ? <IoStar className="h-4 w-4 text-theme-warning" aria-hidden /> : <IoStarOutline className={`h-4 w-4 ${canLead && !full ? "" : "opacity-30"}`} aria-hidden />}
                  <span className="hidden sm:inline">{p.lead ? "Gérant principal" : ""}</span>
                </button>
              )}
            </li>
          );
        })}
      </ul>
    </div>
  );
}
