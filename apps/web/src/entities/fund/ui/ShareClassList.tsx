// A fund's share classes: name, ISIN, currency and Bloomberg ticker; a closed one says so.
// actions: buttons at the end of each line (the administration's page).
import type { ReactNode } from "react";
import { StatusPill } from "@/shared/ui";
import { shareClassLabel, type ShareClass } from "../model/types";

export function ShareClassList({ shareClasses, actions }: { shareClasses: ShareClass[]; actions?: (s: ShareClass) => ReactNode }) {
  return (
    <ul className="-my-2 divide-y divide-border/60">
      {shareClasses.map((s) => (
        <li key={s.id} className="flex flex-col gap-2 py-2.5 sm:flex-row sm:items-center sm:justify-between sm:gap-3">
          <div className="min-w-0 text-sm">
            <p className="flex flex-wrap items-center gap-2 font-medium">
              <span className="break-words">{shareClassLabel(s)}</span>
              {!s.active && <StatusPill tone="neutral">Fermée</StatusPill>}
            </p>
            <p className="flex flex-wrap gap-x-3 text-xs text-content-secondary">
              <span className="font-mono">{s.isin}</span>
              <span>{s.currency}</span>
              {s.bloombergTicker && <span className="break-all font-mono">{s.bloombergTicker}</span>}
            </p>
          </div>
          {actions && <div className="flex shrink-0 gap-2">{actions(s)}</div>}
        </li>
      ))}
    </ul>
  );
}
