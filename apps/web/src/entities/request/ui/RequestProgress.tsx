// Where a conseil stands, at the top of its right column: which side has the ball (a track split
// in two, adviser and manager, the side whose turn it is filled in its colour), whose turn it is
// in words (« À vous de répondre » in the side's colour when it is the reader's), then the steps
// from sent to closed on a bar that fills up to the current one.
import { IoCheckmark } from "react-icons/io5";
import { parisTime } from "@/shared/lib";
import { progressOf, stepsOf, turnOf, type Step } from "../model/progress";
import type { RequestDetail, Side } from "../model/types";

const SIDE_NAME: Record<Side, string> = { adviser: "Conseiller", manager: "Gérant" };
// The colours of the sides, as the team's badges: blue for the advisers, navy for the managers
const FILL: Record<Side, string> = { adviser: "bg-bleu-atlantis text-white", manager: "bg-primary-dark text-white" };
const TEXT: Record<Side, string> = { adviser: "text-bleu-atlantis", manager: "text-primary-dark" };

// "10/11 14:03": the year is the page's
const short = (iso: string) => parisTime(iso).replace(/\/\d{4}/, "");

function Track({ side }: { side: Side | null }) {
  return (
    <div className="grid grid-cols-2 gap-1 rounded-full border bg-surface-bg p-1" role="img" aria-label={side ? `La balle est côté ${SIDE_NAME[side].toLowerCase()}` : "Conseil clôturé"}>
      {(["adviser", "manager"] as const).map((s) => (
        <span
          key={s}
          className={`flex items-center justify-center gap-1.5 rounded-full px-2 py-1.5 text-xs font-medium transition-colors ${
            side === s ? FILL[s] : "text-content-muted"
          }`}
        >
          {side === s && <span className="h-2 w-2 rounded-full bg-white" aria-hidden />}
          {SIDE_NAME[s]}
        </span>
      ))}
    </div>
  );
}

function Dot({ step }: { step: Step }) {
  if (step.state === "done")
    return (
      <span className="flex h-6 w-6 items-center justify-center rounded-full bg-theme-success text-white">
        <IoCheckmark className="h-3.5 w-3.5" aria-hidden />
      </span>
    );
  if (step.state === "current")
    return (
      <span className="flex h-6 w-6 items-center justify-center rounded-full border-2 border-bleu-atlantis bg-surface">
        <span className="h-2.5 w-2.5 animate-pulse rounded-full bg-bleu-atlantis" />
      </span>
    );
  return <span className="h-6 w-6 rounded-full border-2 border-border bg-surface" />;
}

function Steps({ steps }: { steps: Step[] }) {
  const progress = progressOf(steps);
  return (
    <ol className="relative grid grid-cols-4" aria-label="Étapes du conseil">
      {/* The bar from the first dot's centre to the last one's, filled up to the current step */}
      <span aria-hidden className="absolute left-[12.5%] right-[12.5%] top-3 h-1 -translate-y-1/2 rounded-full bg-border">
        <span className="block h-full rounded-full bg-theme-success transition-[width] duration-500" style={{ width: `${progress * 100}%` }} />
      </span>
      {steps.map((s) => (
        <li key={s.label} className="relative flex min-w-0 flex-col items-center gap-1 text-center" aria-current={s.state === "current" ? "step" : undefined}>
          <Dot step={s} />
          <span className={`whitespace-nowrap text-[11px] leading-tight ${s.state === "todo" ? "text-content-muted" : s.state === "current" ? "font-medium text-bleu-atlantis" : "text-content"}`}>
            {s.label}
          </span>
          {s.at && <span className="font-mono text-[10px] tabular-nums text-content-muted">{short(s.at)}</span>}
        </li>
      ))}
    </ol>
  );
}

export function RequestProgress({ request, meId }: { request: RequestDetail; meId: number }) {
  const turn = turnOf(request, meId);
  return (
    <section className="flex flex-col gap-4 rounded-xl border bg-surface p-4 shadow-sm" aria-label="Avancement">
      <Track side={turn.side} />
      <div className="flex flex-col gap-0.5">
        <p className={`flex items-center gap-2 text-lg font-medium leading-tight ${turn.side && turn.mine ? TEXT[turn.side] : turn.side ? "" : "text-theme-success"}`}>
          {turn.title}
        </p>
        <p className="text-sm text-content-secondary">{turn.detail}</p>
      </div>
      <Steps steps={stepsOf(request)} />
    </section>
  );
}

// One line for the phone's header: a dot in the side's colour, whose turn it is, then the detail
export function RequestTurnLine({ request, meId }: { request: RequestDetail; meId: number }) {
  const turn = turnOf(request, meId);
  return (
    <p className="flex min-w-0 items-center gap-1.5 text-xs">
      <span aria-hidden className={`h-2 w-2 shrink-0 rounded-full ${turn.side ? FILL[turn.side] : "bg-theme-success"}`} />
      <span className={`shrink-0 font-medium ${turn.side && turn.mine ? TEXT[turn.side] : ""}`}>{turn.title}</span>
      <span className="truncate text-content-secondary">· {turn.detail}</span>
    </p>
  );
}
