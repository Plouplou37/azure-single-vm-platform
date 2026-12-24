// The opening of a conseil, fixed above its thread (RequestOpening): the conseil in force (its
// lines, its rationale; which version, if it changed) and the message sent with it. Folded to one
// line (who, when, its lines in short) as soon as the thread holds anything else, to leave the room
// to the conversation; unfolded on a click.
// Then the rest of its life in one thread, oldest first:
// - key moments as blocks across the thread: each change with what moved ("2 % → 3 %") and why,
//   the closure with its outcome and reason, a reopening;
// - between them, the messages, floating on the page background: mine on the right, the others' on
//   the left, whatever my side, as in any messaging app. The look tells the side: manager side
//   tinted, adviser side framed, internal notes (manager side only) dashed. A bubble shows who wrote
//   it and from which side; the date and time appear above it only when the message before came
//   from someone else or is more than 30 minutes older (or from another day);
// - smaller steps (taken, status changed, reminders) as discreet lines where they happened.
import { useId, useState, type ReactNode } from "react";
import {
  IoAlertCircleOutline,
  IoCheckmarkCircleOutline,
  IoChevronDown,
  IoCreateOutline,
  IoFlagOutline,
  IoPaperPlaneOutline,
  IoRefreshOutline,
} from "react-icons/io5";
import { AttachmentList } from "@/entities/document";
import { SIDE_LABEL } from "@/entities/fund";
import {
  CONCLUSION_LABEL,
  describeHistory,
  diffLines,
  isLegacyAdvice,
  legacyLines,
  KIND_LABEL,
  lineAmount,
  OUTCOME_LABEL,
  personName,
  SIDE_TEXT,
  type Advice,
  type AdviceLine,
  type AdviceVersion,
  type HistoryEntry,
  type LegacyAdvice,
  type Message,
  type Outcome,
  type RequestDetail,
} from "@/entities/request";
import { parisTime } from "@/shared/lib";

const GAP_MS = 30 * 60 * 1000;
const parisDay = (iso: string) => new Date(iso).toLocaleDateString("fr-FR", { timeZone: "Europe/Paris" });
const LEGACY_DIRECTION: Record<string, string> = { buy: "Achat", sell: "Vente", switch: "Arbitrage" };

// "14:03" today, "10/11/2026 14:03" another day
function stamp(iso: string): string {
  if (parisDay(iso) !== parisDay(new Date().toISOString())) return parisTime(iso);
  return new Date(iso).toLocaleTimeString("fr-FR", { timeZone: "Europe/Paris", hour: "2-digit", minute: "2-digit" });
}

function Bubble({ message, mine }: { message: Message; mine: boolean }) {
  const look = message.internal
    ? "border border-dashed border-theme-warning/70 bg-theme-warning/10"
    : message.side === "manager"
      ? "bg-bleu-atlantis/10"
      : "border bg-surface/80";
  return (
    <article className={`flex max-w-[min(42rem,88%)] flex-col gap-1.5 rounded-2xl px-3.5 py-2.5 ${mine ? "self-end rounded-br-md" : "self-start rounded-bl-md"} ${look}`}>
      <header className="flex flex-wrap items-baseline gap-x-2 text-xs">
        <span className="font-medium text-content">
          {personName(message.author)}
          {mine && <span className="font-normal text-content-muted"> (vous)</span>}
        </span>
        <span className={`eyebrow !text-[10px] ${message.internal ? "!text-theme-warning" : ""}`} title={message.internal ? "Visible des gérants seulement, jamais du conseiller" : undefined}>
          {message.internal ? "Note interne" : message.side ? SIDE_LABEL[message.side] : ""}
        </span>
      </header>
      <p className="whitespace-pre-wrap break-words text-sm leading-relaxed">{message.body}</p>
      <AttachmentList documents={message.documents} />
    </article>
  );
}

function HistoryLine({ entry }: { entry: HistoryEntry }) {
  return (
    <p className="mx-auto max-w-xl px-4 py-1 text-center text-xs text-content-muted" role="note">
      {describeHistory(entry)} · <time dateTime={entry.createdAt}>{stamp(entry.createdAt)}</time>
    </p>
  );
}

// The date and time above a message or a block, on its side (mine on the right)
function Stamp({ at, right }: { at: string; right: boolean }) {
  return (
    <time dateTime={at} className={`mt-2 px-1 text-[11px] tabular-nums text-content-muted ${right ? "self-end" : "self-start"}`}>
      {stamp(at)}
    </time>
  );
}

// A key moment: a card across the thread, its title and who, its date and time above it like a
// message's (on the right when I did it, on the left otherwise)
function Block({ icon, title, by, at, right, tone = "neutral", children }: { icon: ReactNode; title: string; by: string; at: string; right: boolean; tone?: "neutral" | "success"; children?: ReactNode }) {
  const look = tone === "success" ? "border-theme-success/40 bg-theme-success/5" : "bg-surface/90";
  return (
    <>
      <Stamp at={at} right={right} />
      <section className={`mb-2 flex w-full flex-col gap-2.5 rounded-xl border p-3.5 shadow-sm ${look}`}>
        <header className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
          <span className={tone === "success" ? "text-theme-success" : "text-bleu-atlantis"} aria-hidden>
            {icon}
          </span>
          <h3 className="text-sm font-medium">{title}</h3>
          <span className="text-xs text-content-muted">{by}</span>
        </header>
        {children}
      </section>
    </>
  );
}

const sideTone = (side: AdviceLine["side"]) => (side === "sell" ? "text-theme-error" : side === "buy" ? "text-theme-success" : "text-content-secondary");

// "Vente · Apple (US0378331005) · 2 %"
function LineRow({ line, children, struck }: { line: AdviceLine; children?: ReactNode; struck?: boolean }) {
  return (
    <li className={`flex items-start justify-between gap-3 px-3 py-1.5 text-sm ${struck ? "text-content-muted line-through" : ""}`}>
      <div className="min-w-0">
        <span className={`mr-2 text-xs font-medium ${struck ? "" : sideTone(line.side)}`}>{line.side ? SIDE_TEXT[line.side] : "—"}</span>
        <span className="break-words">{line.instrument || line.isin}</span>
        {line.instrument && line.isin && <span className="ml-1.5 font-mono text-xs text-content-secondary">{line.isin}</span>}
      </div>
      <div className="shrink-0 text-right tabular-nums">{children ?? lineAmount(line)}</div>
    </li>
  );
}

// The lines: framed and tinted, the main thing to read in a block
const LIST = "flex flex-col divide-y divide-bleu-atlantis/15 rounded-lg border border-bleu-atlantis/25 bg-bleu-atlantis/5";

function Rationale({ text, label = "Justification" }: { text?: string; label?: string }) {
  if (!text) return null;
  return (
    <div className="text-sm">
      <span className="text-xs font-medium text-content-secondary">{label} : </span>
      <span className="whitespace-pre-wrap break-words">{text}</span>
    </div>
  );
}

function LegacyContent({ form }: { form: LegacyAdvice }) {
  return (
    <>
      <p className="text-xs font-medium uppercase tracking-wide text-content-secondary">{LEGACY_DIRECTION[form.direction] ?? form.direction}</p>
      <ul className={LIST} aria-label="Lignes du conseil">
        {legacyLines(form).map((l, i) => (
          <LineRow key={i} line={l} />
        ))}
      </ul>
      <Rationale text={form.rationale} />
    </>
  );
}

// The conseil as it was sent: its lines (and, written before the free lines, its nature and rationale)
function Content({ form }: { form: Advice | LegacyAdvice }) {
  if (isLegacyAdvice(form)) return <LegacyContent form={form} />;
  return (
    <>
      {form.kind && <p className="text-xs font-medium uppercase tracking-wide text-content-secondary">{KIND_LABEL[form.kind]}</p>}
      {form.lines.length > 0 && (
        <ul className={LIST} aria-label="Lignes du conseil">
          {form.lines.map((l, i) => (
            <LineRow key={i} line={l} />
          ))}
        </ul>
      )}
      <Rationale text={form.rationale} />
    </>
  );
}

// What a change moved, against the version before it
function Changes({ before, after }: { before: Advice | LegacyAdvice; after: Advice | LegacyAdvice }) {
  if (isLegacyAdvice(before) || isLegacyAdvice(after)) return <Content form={after} />;
  const changes = diffLines(before.lines, after.lines).filter((c) => c.status !== "same");
  // The nature and the rationale: only on the versions written before the free lines
  const kindChanged = after.kind !== undefined && before.kind !== after.kind;
  const rationaleChanged = after.rationale !== undefined && before.rationale !== after.rationale;
  return (
    <>
      {kindChanged && (
        <p className="text-sm">
          <span className="text-xs font-medium text-content-secondary">Nature : </span>
          {before.kind ? KIND_LABEL[before.kind] : "—"} → {after.kind ? KIND_LABEL[after.kind] : "—"}
        </p>
      )}
      {changes.length > 0 && (
        <ul className={LIST} aria-label="Lignes modifiées">
          {changes.map((c, i) =>
            c.status === "changed" ? (
              <LineRow key={i} line={c.line}>
                <span className="text-content-muted line-through">
                  {c.before.side !== c.line.side && c.before.side ? `${SIDE_TEXT[c.before.side]} ` : ""}
                  {lineAmount(c.before)}
                </span>
                {" → "}
                <span className="font-medium">{lineAmount(c.line)}</span>
              </LineRow>
            ) : c.status === "added" ? (
              <LineRow key={i} line={c.line}>
                <span className="mr-1.5 text-xs text-theme-success">Ajoutée</span>
                {lineAmount(c.line)}
              </LineRow>
            ) : (
              <LineRow key={i} line={c.line} struck />
            ),
          )}
        </ul>
      )}
      {rationaleChanged && <Rationale text={after.rationale} label="Nouvelle justification" />}
      {changes.length === 0 && !kindChanged && !rationaleChanged && <p className="text-sm text-content-secondary">Contenu inchangé.</p>}
    </>
  );
}

const by = (who: { author: { id: number; name: string; email: string } | null; side?: string | null }, meId: number) =>
  `${personName(who.author)}${who.author?.id === meId ? " (vous)" : ""}${who.side === "adviser" || who.side === "manager" ? ` · ${SIDE_LABEL[who.side]}` : ""}`;

// Mine: on the right of the thread
const mine = (who: { author: { id: number } | null }, meId: number) => who.author?.id === meId;

// A change of the content (the first version is the opening, fixed above the thread)
function VersionBlock({ version, previous, meId }: { version: AdviceVersion; previous: AdviceVersion; meId: number }) {
  return (
    <Block icon={<IoCreateOutline className="h-4 w-4" />} title={`Modification · version ${version.version}`} by={by(version, meId)} at={version.createdAt} right={mine(version, meId)}>
      <Changes before={previous.form} after={version.form} />
      {version.reason && <Rationale text={version.reason} label="Motif" />}
    </Block>
  );
}

// The message sent with the conseil: the first one, by its author, written as it was sent (the
// message is optional: a later reply of the author is not the opening)
const SENT_WITH_MS = 60_000;
const openingMessage = (request: RequestDetail) => {
  const first = request.messages[0];
  if (!first || first.author.id !== request.author.id || first.internal) return null;
  const sentAt = new Date(request.submittedAt ?? request.createdAt).getTime();
  return Math.abs(new Date(first.createdAt).getTime() - sentAt) < SENT_WITH_MS ? first : null;
};

// The conseil in one line, for the folded opening: its lines ("Achat Or physique 2 % · Vente …"),
// or else the start of its message
function summaryOf(request: RequestDetail, message: Message | null): string {
  const form = request.form;
  const lines = !form ? [] : isLegacyAdvice(form) ? legacyLines(form) : form.lines;
  const text = lines.map((l) => [l.side ? SIDE_TEXT[l.side] : "", l.instrument || l.isin, lineAmount(l)].filter(Boolean).join(" ")).join(" · ");
  return text || (message?.body.split("\n").find((line) => line.trim()) ?? "");
}

// Fixed at the top of the conversation: what was asked, as it stands now, and the words sent with it.
// Unfolded while the thread holds nothing else, folded otherwise; the reader unfolds or folds it.
// info: what opens the rest of what the conseil is, at the top right
export function RequestOpening({ request, meId, info }: { request: RequestDetail; meId: number; info?: ReactNode }) {
  const current = request.versions.at(-1);
  const message = openingMessage(request);
  const sentAt = request.submittedAt ?? request.createdAt;
  const alone = request.messages.filter((m) => m !== message).length + request.history.length + Math.max(0, request.versions.length - 1) === 0;
  const [open, setOpen] = useState(alone);
  const bodyId = useId();
  const summary = summaryOf(request, message);
  const changed = current && current.version > 1;
  return (
    <section className={`flex flex-col rounded-xl border bg-surface shadow-sm ${open ? "gap-2.5 p-3.5" : "gap-1 px-3.5 py-2.5"}`} aria-label="Conseil envoyé">
      <header className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
        <span className="text-bleu-atlantis" aria-hidden>
          <IoPaperPlaneOutline className="h-4 w-4" />
        </span>
        <h3 className="text-sm font-medium">Conseil envoyé</h3>
        <span className="text-xs text-content-muted">
          {by({ author: request.author, side: "adviser" }, meId)} · {parisTime(sentAt)}
        </span>
        <span className="ml-auto flex items-center gap-2">
          {changed && (
            <span className="rounded-md border border-bleu-atlantis/30 bg-bleu-atlantis/5 px-1.5 py-0.5 text-[11px] text-bleu-atlantis">
              {open ? `Version ${current.version} en vigueur · modifiée par ${personName(current.author)} le ${parisTime(current.createdAt)}` : `Version ${current.version}`}
            </span>
          )}
          {info}
          <button
            type="button"
            onClick={() => setOpen((o) => !o)}
            aria-expanded={open}
            aria-controls={bodyId}
            className="inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 text-xs font-medium text-bleu-atlantis transition-colors hover:bg-bleu-atlantis/10"
          >
            {open ? "Masquer" : "Afficher"}
            <IoChevronDown className={`h-3.5 w-3.5 transition-transform ${open ? "rotate-180" : ""}`} aria-hidden />
          </button>
        </span>
      </header>
      {open ? (
        <div id={bodyId} className="flex flex-col gap-2.5">
          {request.form && <Content form={request.form} />}
          {message && (
            <div className="flex flex-col gap-1.5 border-t pt-2.5">
              <p className="whitespace-pre-wrap break-words text-sm leading-relaxed">{message.body}</p>
              <AttachmentList documents={message.documents} />
            </div>
          )}
        </div>
      ) : (
        summary && (
          <button type="button" onClick={() => setOpen(true)} className="truncate text-left text-sm text-content-secondary transition-colors hover:text-content" title="Afficher le conseil">
            {summary}
          </button>
        )
      )}
    </section>
  );
}

// " : Accepté" from an event's outcome, or nothing
const issueOf = (e: HistoryEntry) => {
  const outcome = e.detail?.outcome as Outcome | undefined;
  return outcome && OUTCOME_LABEL[outcome] ? ` : ${OUTCOME_LABEL[outcome]}` : "";
};

type Item =
  | { at: string; rank: number; key: string; kind: "message"; message: Message }
  | { at: string; rank: number; key: string; kind: "history"; entry: HistoryEntry }
  | { at: string; rank: number; key: string; kind: "version"; version: AdviceVersion; previous: AdviceVersion | null };

export function RequestThread({ request, meId }: { request: RequestDetail; meId: number }) {
  const { history, versions } = request;
  // The opening (the first version, the message sent with it) is fixed above the thread
  const opening = openingMessage(request);
  const messages = request.messages.filter((m) => m !== opening);
  // Same second: a change first, then its message, then what the message caused (a reply that
  // takes the conseil); then by id
  const items: Item[] = [
    ...versions.slice(1).map((v, i) => ({ at: v.createdAt, rank: 0, key: `v${v.version}`, kind: "version" as const, version: v, previous: versions[i] ?? null })),
    ...messages.map((m) => ({ at: m.createdAt, rank: 1, key: `m${m.id}`, kind: "message" as const, message: m })),
    ...history.map((h) => ({ at: h.createdAt, rank: 2, key: `h${h.id}`, kind: "history" as const, entry: h })),
  ];
  items.sort((a, b) => a.at.localeCompare(b.at) || a.rank - b.rank || a.key.localeCompare(b.key, undefined, { numeric: true }));
  const lastClosure = [...history].reverse().find((h) => h.type === "request.closed");

  const nodes: ReactNode[] = [];
  let previous: Message | null = null;
  for (const item of items) {
    if (item.kind === "message") {
      const m = item.message;
      const someoneElse = !previous || previous.author.id !== m.author.id || previous.internal !== m.internal;
      const old = !previous || new Date(m.createdAt).getTime() - new Date(previous.createdAt).getTime() > GAP_MS || parisDay(previous.createdAt) !== parisDay(m.createdAt);
      if (someoneElse || old) nodes.push(<Stamp key={`t${item.key}`} at={m.createdAt} right={mine(m, meId)} />);
      nodes.push(<Bubble key={item.key} message={m} mine={mine(m, meId)} />);
      previous = m;
      continue;
    }
    previous = null; // after a block, the next message shows its time again
    if (item.kind === "version") {
      nodes.push(item.previous && <VersionBlock key={item.key} version={item.version} previous={item.previous} meId={meId} />);
    } else if (item.entry.type === "request.close_proposed") {
      // The manager side closes: the outcome and the conclusion, for the adviser side to validate
      const e = item.entry;
      nodes.push(
        <Block key={item.key} icon={<IoFlagOutline className="h-4 w-4" />} title={`Clôture proposée${issueOf(e)}`} by={by(e, meId)} at={e.createdAt} right={mine(e, meId)}>
          {e.detail?.version && <p className="text-xs text-content-secondary">Sur la version {e.detail.version} du conseil</p>}
          {e.detail?.reason && <Rationale text={e.detail.reason} label={CONCLUSION_LABEL} />}
        </Block>,
      );
    } else if (item.entry.type === "request.close_contested") {
      const e = item.entry;
      nodes.push(
        <Block key={item.key} icon={<IoAlertCircleOutline className="h-4 w-4" />} title="Clôture contestée" by={by(e, meId)} at={e.createdAt} right={mine(e, meId)}>
          {e.detail?.reason && <Rationale text={e.detail.reason} label="Motif" />}
        </Block>,
      );
    } else if (item.entry.type === "request.closed" && item.entry.detail?.from === "closing") {
      // The closure proposed, validated by the adviser side: the conclusion is in the proposal above
      const e = item.entry;
      nodes.push(
        <Block
          key={item.key}
          tone="success"
          icon={<IoCheckmarkCircleOutline className="h-4 w-4" />}
          title={`Clôture validée${issueOf(e)}`}
          by={by(e, meId)}
          at={e.createdAt}
          right={mine(e, meId)}
        />,
      );
    } else if (item.entry.type === "request.closed") {
      // Closed by a manager at once, before the closures were validated
      const e = item.entry;
      // Closures from before the conclusion was kept with the event: the request's own
      const reason = e.detail?.reason ?? (e === lastClosure ? request.outcomeReason : null);
      nodes.push(
        <Block key={item.key} tone="success" icon={<IoCheckmarkCircleOutline className="h-4 w-4" />} title={`Conseil clôturé${issueOf(e)}`} by={by(e, meId)} at={e.createdAt} right={mine(e, meId)}>
          {e.detail?.version && <p className="text-xs text-content-secondary">Sur la version {e.detail.version} du conseil</p>}
          {reason && <Rationale text={reason} label={CONCLUSION_LABEL} />}
        </Block>,
      );
    } else if (item.entry.type === "request.reopened") {
      const e = item.entry;
      nodes.push(
        <Block key={item.key} icon={<IoRefreshOutline className="h-4 w-4" />} title="Conseil rouvert" by={by(e, meId)} at={e.createdAt} right={mine(e, meId)}>
          {e.detail?.reason && <Rationale text={e.detail.reason} label="Motif" />}
        </Block>,
      );
    } else {
      nodes.push(<HistoryLine key={item.key} entry={item.entry} />);
    }
  }

  return (
    <div className="flex flex-col gap-1.5" aria-label="Discussion">
      {nodes}
    </div>
  );
}
