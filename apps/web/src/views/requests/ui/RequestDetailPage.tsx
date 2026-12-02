"use client";
// One conseil, on a screen that never scrolls as a whole: only its parts do.
// - Left (about 1/4, computers only): the other conseils of the same fund (of the same range, for a
//   conseil about several funds), to go from one to the next.
//   The one on screen is highlighted there: its name is not repeated in the centre.
// - Centre (about 1/2): the conseil in force and the message sent with it, fixed at the top; under
//   them its life in one thread (each change, the messages, the closure), the answer bar kept at the
//   bottom.
// - Right (a bit over 1/4), on a grey panel: where it stands (whose turn it is, its steps), what can
//   be done, who follows the fund, the rest of what it is (people, dates), the documents exchanged.
// Below lg, the conversation and the details become two tabs, in a bar at the bottom of the screen;
// with no list on the left, a header names the conseil and carries its actions above the thread.
// A draft opens in its form instead, for its author.
import Link from "next/link";
import { useCallback, useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { Popover, PopoverButton, PopoverPanel } from "@headlessui/react";
import { IoArrowBack, IoChatbubblesOutline, IoDocumentAttachOutline, IoDocumentTextOutline, IoDownloadOutline, IoInformationCircleOutline } from "react-icons/io5";
import { formatSize } from "@/entities/document";
import { FundTeam, type FundMember } from "@/entities/fund";
import {
  fundsLabel,
  isLegacyAdvice,
  KIND_LABEL,
  OUTCOME_LABEL,
  personName,
  RequestProgress,
  requestLabel,
  RequestStatusPill,
  RequestTurnLine,
  URGENCY_LABEL,
  type RequestDetail,
} from "@/entities/request";
import { AmendRequest } from "@/features/amend-request";
import { CreateRequestForm } from "@/features/create-request";
import { RequestActions } from "@/features/request-actions";
import { ReplyForm } from "@/features/request-reply";
import { api } from "@/shared/api";
import { errorMessage, frenchDay, parisTime } from "@/shared/lib";
import { useLive } from "@/shared/lib/live";
import { AddTool, Alert, BackLink, Card, Loading, MarginTools, Note, PageHeader, StatusPill } from "@/shared/ui";
import { RequestInbox } from "@/widgets/request-inbox";
import { RequestOpening, RequestThread } from "@/widgets/request-thread";

type Tab = "discussion" | "details";

function Section({ title, children, className = "flex" }: { title: string; children: ReactNode; className?: string }) {
  return (
    <section className={`${className} flex-col gap-3 border-b border-border/60 pb-5 last:border-b-0 last:pb-0`}>
      <h2 className="eyebrow">{title}</h2>
      {children}
    </section>
  );
}

function Fact({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="flex min-w-0 items-baseline justify-between gap-3 text-sm">
      <dt className="shrink-0 text-content-secondary">{label}</dt>
      <dd className="min-w-0 break-words text-right">{children}</dd>
    </div>
  );
}

// The rest of what a conseil is (its fund, type, people, dates), in a bubble opened from the « i »
// at the top right of its opening
function InfoButton({ request }: { request: RequestDetail }) {
  const advice = request.form && !isLegacyAdvice(request.form) ? request.form : null;
  return (
    <Popover className="relative">
      <PopoverButton
        aria-label="Informations sur le conseil"
        title="Informations"
        className="inline-flex h-7 w-7 items-center justify-center rounded-full text-content-secondary transition-colors hover:bg-bleu-atlantis/10 hover:text-bleu-atlantis focus:outline-none data-[open]:bg-bleu-atlantis/10 data-[open]:text-bleu-atlantis"
      >
        <IoInformationCircleOutline className="h-5 w-5" aria-hidden />
      </PopoverButton>
      <PopoverPanel
        anchor={{ to: "bottom end", gap: 6, padding: 8 }}
        transition
        className="z-50 w-72 rounded-xl border bg-surface p-4 shadow-lg transition duration-150 ease-out data-[closed]:-translate-y-1 data-[closed]:opacity-0"
      >
        <h2 className="eyebrow mb-2">Informations</h2>
        <dl className="flex flex-col gap-1.5">
          <Fact label="Référence">
            <span className="font-mono text-xs">{requestLabel(request)}</span>
          </Fact>
          {request.funds.length > 1 && request.range && <Fact label="Gamme">{request.range.name}</Fact>}
          <Fact label="Fonds">
            <span className="flex flex-col items-end">
              {request.funds.map((f) => (
                <Link key={f.id} href={`/fonds/${f.id}`} className="text-link">
                  {f.name}
                </Link>
              ))}
            </span>
          </Fact>
          {advice?.kind && <Fact label="Nature">{KIND_LABEL[advice.kind]}</Fact>}
          <Fact label="Envoyé par">{personName(request.author)}</Fact>
          <Fact label="Pris en charge par">{request.assignee ? personName(request.assignee) : "Personne"}</Fact>
          <Fact label="Envoyé le">{parisTime(request.submittedAt ?? request.createdAt)}</Fact>
          <Fact label="Urgence">{URGENCY_LABEL[request.urgency]}</Fact>
          {request.desiredOn && <Fact label="Souhaité pour le">{frenchDay(request.desiredOn)}</Fact>}
          {request.status === "closed" && request.outcome && (
            <>
              <Fact label="Issue">{OUTCOME_LABEL[request.outcome]}</Fact>
              <Fact label="Clôturé le">{parisTime(request.closedAt)}</Fact>
            </>
          )}
          {request.status === "closing" && request.outcome && <Fact label="Issue proposée">{OUTCOME_LABEL[request.outcome]}</Fact>}
        </dl>
      </PopoverPanel>
    </Popover>
  );
}

const hasActions = (a: RequestDetail["actions"]) => a.amend || a.take || a.close.length > 0 || a.validateClose || a.contestClose || a.reopen;

function Actions({ request, onChange }: { request: RequestDetail; onChange: () => void }) {
  return (
    <div className="flex flex-wrap gap-2">
      <AmendRequest request={request} onChange={onChange} />
      <RequestActions request={request} onChange={onChange} />
    </div>
  );
}

// Phones and tablets, at the top of the conversation, under the top bar (the thread scrolls below
// it): what it is, where it stands, what can be done
function Header({ request, meId, onChange }: { request: RequestDetail; meId: number; onChange: () => void }) {
  const advice = request.form && !isLegacyAdvice(request.form) ? request.form : null;
  return (
    // Two short lines: the subject with its status, then reference, fund and type; the actions below
    <section className="flex shrink-0 flex-col gap-1.5 rounded-xl border bg-surface/95 px-2 py-1.5 shadow-sm lg:hidden">
      <div className="flex items-center gap-1.5">
        <Link href="/conseils" aria-label="Tous les conseils" className="shrink-0 rounded p-1.5 text-content-secondary hover:text-content">
          <IoArrowBack className="h-4 w-4" aria-hidden />
        </Link>
        <div className="flex min-w-0 flex-1 flex-col">
          <h1 className="truncate text-sm font-medium leading-tight">{request.subject}</h1>
          <p className="truncate text-[11px] text-content-secondary">
            <span className="font-mono">{requestLabel(request)}</span> · {fundsLabel(request)}
          </p>
        </div>
        <div className="flex shrink-0 items-center gap-1">
          {request.urgency === "high" && <StatusPill tone="error">Urgent</StatusPill>}
          {request.status === "closed" && request.outcome ? <StatusPill tone="success">{OUTCOME_LABEL[request.outcome]}</StatusPill> : <RequestStatusPill status={request.status} />}
        </div>
      </div>
      <div className="pl-1">
        <RequestTurnLine request={request} meId={meId} />
      </div>
      {hasActions(request.actions) && (
        <div className="pb-0.5 pl-1">
          <Actions request={request} onChange={onChange} />
        </div>
      )}
    </section>
  );
}

// Right, on a grey panel: where it stands, what can be done (computers: on phones it is in the
// header), who follows the fund, the documents. The rest is in the « i » of the opening.
function DetailsColumn({ request, members, meId, onChange }: { request: RequestDetail; members: FundMember[] | null; meId: number; onChange: () => void }) {
  const documents = request.messages.flatMap((m) => m.documents.map((d) => ({ ...d, author: m.author, at: m.createdAt })));

  return (
    // One grey panel down the whole column, as on the home page
    <div className="flex min-h-full flex-col gap-5 rounded-lg bg-surface-bg p-4 sm:p-5">
      <RequestProgress request={request} meId={meId} />
      {hasActions(request.actions) && (
        <Section title="Actions" className="hidden lg:flex">
          <Actions request={request} onChange={onChange} />
        </Section>
      )}
      <Section title={request.funds.length > 1 ? "Membres de la gamme" : "Membres du fonds"}>{!members ? <Loading /> : <FundTeam members={members} stacked />}</Section>

      <Section title={`Documents échangés (${documents.length})`}>
        {documents.length === 0 ? (
          <p className="text-sm text-content-secondary">Aucun document pour l'instant.</p>
        ) : (
          <ul className="flex flex-col gap-1.5">
            {documents.map((d) => (
              <li key={d.id}>
                <a href={`/api/documents/${d.id}`} download className="group flex items-start gap-2 rounded-md px-1.5 py-1 hover:bg-surface/70">
                  <IoDocumentAttachOutline className="mt-0.5 h-4 w-4 shrink-0 text-content-secondary" aria-hidden />
                  <span className="flex min-w-0 flex-1 flex-col">
                    <span className="truncate text-sm group-hover:text-bleu-atlantis">{d.name}</span>
                    <span className="text-xs text-content-muted">
                      {personName(d.author)} · {parisTime(d.at)} · {formatSize(d.size)}
                    </span>
                  </span>
                  <IoDownloadOutline className="mt-0.5 h-4 w-4 shrink-0 text-content-secondary" aria-label="Télécharger" />
                </a>
              </li>
            ))}
          </ul>
        )}
      </Section>
    </div>
  );
}

const TABS: { key: Tab; label: string; icon: ReactNode }[] = [
  { key: "discussion", label: "Discussion", icon: <IoChatbubblesOutline className="h-5 w-5" aria-hidden /> },
  { key: "details", label: "Détails", icon: <IoDocumentTextOutline className="h-5 w-5" aria-hidden /> },
];

export function RequestDetailPage({ id, meId }: { id: string; meId: number }) {
  const [request, setRequest] = useState<RequestDetail | null>(null);
  const [members, setMembers] = useState<FundMember[] | null>(null);
  const [error, setError] = useState("");
  const [tab, setTab] = useState<Tab>("discussion");
  const scroller = useRef<HTMLDivElement>(null);
  const atBottom = useRef(true);

  const load = useCallback(async () => {
    const result = await api<RequestDetail>(`/requests/${encodeURIComponent(id)}`);
    if (result.ok) setRequest(result.data);
    else setError(errorMessage(result.error));
  }, [id]);
  // Another conseil chosen on the left: it opens on its latest message
  useEffect(() => {
    atBottom.current = true;
    void load();
  }, [load]);
  // Someone else replied, changed, took or closed it: shown at once, no refresh needed
  useLive("request", (changed) => {
    if (changed === null || String(changed) === id) void load();
  });

  const fundId = request?.funds[0]?.id; // the members of its range: the same on each of its funds
  useEffect(() => {
    if (!fundId) return;
    void api<{ members: FundMember[] }>(`/funds/${fundId}`).then((r) => setMembers(r.ok ? r.data.members : []));
  }, [fundId]);

  // The conversation opens on its latest message, and follows new ones while the reader is at the
  // bottom (not when they scrolled up to read something older)
  const count = request ? request.messages.length + request.history.length + request.versions.length : 0;
  useLayoutEffect(() => {
    const el = scroller.current;
    if (el && atBottom.current) el.scrollTop = el.scrollHeight;
  }, [count, tab, request?.id]);

  if (!request) return error ? <Alert>{error}</Alert> : <Loading />;

  // A draft: its author takes it up again in the form
  if (request.status === "draft") {
    return (
      <>
        <BackLink href="/conseils" label="Tous les conseils" className="-ml-2 lg:hidden" />
        <PageHeader title="Brouillon" description="Visible de vous seul. Le gérant ne le reçoit qu'à l'envoi." />
        <Card rail className="max-w-4xl">
          {request.actions.edit ? <CreateRequestForm draft={request} onChange={() => void load()} /> : <Note>Ce brouillon ne peut plus être modifié.</Note>}
        </Card>
      </>
    );
  }

  // Each part scrolls on its own, from the top of the screen: it passes under the translucent top
  // bar instead of stopping short below it (hence the top padding), and shows no scrollbar
  const several = request.funds.length > 1;
  const column = "no-scrollbar min-h-0 flex-col gap-4 overflow-y-auto overscroll-contain pt-[4.5rem] lg:flex lg:pt-4";

  return (
    // The whole screen, under the top bar too, with the same side margins as the bar (from lg up, those
    // of every page: Main). From lg up:
    // the fund's conseils, the conversation (about half), the details. On phones, the tab bar takes
    // the bottom.
    <div className="fixed inset-x-0 bottom-14 top-0 z-10 px-2 sm:px-4 lg:bottom-0 lg:left-48 lg:px-8 xl:px-12 2xl:px-20">
      {/* « + » under the arrow: a new conseil, on this fund for an adviser who may write on it */}
      <MarginTools>
        <AddTool
          href={request.mySide === "adviser" && request.myLevel === "contributor" ? `/conseils/nouvelle?fonds=${request.funds[0]?.id}` : "/conseils/nouvelle"}
          label="Nouveau conseil"
        />
      </MarginTools>
      <div className="grid h-full gap-4 lg:grid-cols-[3fr_6fr_3.5fr]">
        <aside className={`${column} hidden pb-4`} aria-label={several ? "Les conseils de la gamme" : "Les conseils du fonds"}>
          <div className="flex min-w-0 flex-col">
            <h2 className="eyebrow">{several ? "Conseils de la gamme" : "Conseils du fonds"}</h2>
            {several ? (
              <span className="truncate text-xl font-medium tracking-tight sm:text-2xl">{request.range?.name ?? fundsLabel(request)}</span>
            ) : (
              <Link href={`/fonds/${request.funds[0]?.id}`} className="truncate text-xl font-medium tracking-tight hover:text-bleu-atlantis sm:text-2xl">
                {request.funds[0]?.name}
              </Link>
            )}
          </div>
          <RequestInbox scope={several && request.range ? { range: request.range.id } : { fund: request.funds[0]?.id ?? 0 }} currentId={request.id} />
        </aside>

        <section className={`${tab === "discussion" ? "flex" : "hidden"} min-h-0 flex-col pt-[4.5rem] lg:flex lg:pt-0`} aria-label="Conversation">
          <Header request={request} meId={meId} onChange={() => void load()} />
          {/* The conseil and its first message stay in view, folded to one line once the thread has
              more; unfolded and long, they scroll within their own frame. Its own state per conseil. */}
          <div className="no-scrollbar mt-2 max-h-[38%] shrink-0 overflow-y-auto overscroll-contain lg:mt-4">
            <RequestOpening key={request.id} request={request} meId={meId} info={<InfoButton request={request} />} />
          </div>
          <div
            ref={scroller}
            onScroll={(e) => {
              const el = e.currentTarget;
              atBottom.current = el.scrollHeight - el.scrollTop - el.clientHeight < 80;
            }}
            className="no-scrollbar min-h-0 flex-1 overflow-y-auto overscroll-contain px-1 pb-2 pt-3 lg:pt-4"
          >
            <RequestThread request={request} meId={meId} />
          </div>
          <div className="shrink-0 pb-2 pt-2 lg:pb-4">
            {request.actions.reply ? (
              <ReplyForm
                requestId={request.id}
                fundId={request.funds[0]?.id ?? 0}
                canNote={request.actions.note}
                onSent={() => {
                  atBottom.current = true;
                  void load();
                }}
              />
            ) : (
              <Note className="rounded-xl border bg-surface/90 p-3 text-center">
                {request.status === "closed"
                  ? "Conseil clôturé : la discussion est fermée."
                  : request.status === "closing"
                    ? request.actions.validateClose
                      ? "Clôture proposée par le gérant : validez-la ou contestez-la, en haut de la page."
                      : "Clôture proposée : le conseiller la valide ou la conteste."
                    : request.myLevel === "reader"
                    ? "Votre accès à ce fonds est en lecture seule : vous suivez la discussion sans y répondre."
                    : "Vous consultez ce conseil sans être membre du fonds : seuls ses membres y répondent."}
              </Note>
            )}
          </div>
        </section>

        <aside className={`${column} ${tab === "details" ? "flex" : "hidden"} pb-2 lg:pb-4`} aria-label="Avancement, membres et documents">
          <DetailsColumn request={request} members={members} meId={meId} onChange={() => void load()} />
        </aside>
      </div>

      {/* Phones and tablets: the conversation and the details as tabs, at the bottom of the screen */}
      <nav aria-label="Parties du conseil" className="pb-safe fixed inset-x-0 bottom-0 z-20 flex h-14 border-t bg-surface/95 backdrop-blur lg:hidden">
        {TABS.map((t) => (
          <button
            key={t.key}
            type="button"
            onClick={() => setTab(t.key)}
            aria-current={tab === t.key ? "page" : undefined}
            className={`flex flex-1 flex-col items-center justify-center gap-0.5 text-xs ${tab === t.key ? "font-medium text-bleu-atlantis" : "text-content-secondary"}`}
          >
            {t.icon}
            {t.label}
          </button>
        ))}
      </nav>
    </div>
  );
}
