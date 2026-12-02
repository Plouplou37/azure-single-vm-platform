"use client";
// One range of funds (« gamme ») in the administration's column (docs/roles-and-rights.md), in the
// order it is set up:
// 1. its name (the pencil renames it) and its funds (a click opens a fund's sheet);
// 2. who manages it (one management company) and who advises it (any organisations): chosen in a
//    list, linked at once;
// 3. a click on an organisation unfolds its people: ticked, they follow the range, and so see all
//    its funds; on the manager side a star marks its lead managers (two at most).
// At the bottom, folded: the people following it outside those organisations (accesses given
// before the links: to sort out) and the past accesses. Every action goes through the API,
// recorded in the audit trail. Auditors read.
import { useCallback, useEffect, useState } from "react";
import { IoAdd, IoChevronDown, IoChevronForward } from "react-icons/io5";
import { FollowerList, SIDE_LABEL, type FollowerRow, type Level, type Side } from "@/entities/fund";
import { api } from "@/shared/api";
import { errorMessage, frenchDay, parisTime } from "@/shared/lib";
import { ActionMenu, Alert, Button, ConfirmDialog, Loading, SELECT_CLASS, StatusPill, useToast } from "@/shared/ui";
import type { OrganisationRef } from "../model/types";
import { deleteRangeAction, DeleteRangeDialog, type RangeToDelete } from "./DeleteRangeDialog";
import { InlineName } from "./InlineName";

type Access = {
  accessId: number;
  userId: number;
  name: string;
  email: string;
  active: boolean;
  organisation: string | null;
  side: Side;
  level: Level;
  lead: boolean;
  startsOn: string;
  endsOn: string | null;
  addedAt: string;
  addedBy: string | null;
  endedAt: string | null;
  endedBy: string | null;
};
type LinkedOrganisation = { id: number; name: string; type: string; active: boolean; side: Side; members: FollowerRow[] };
type Range = {
  id: number;
  name: string;
  today: string;
  funds: { id: number; name: string; active: boolean }[];
  organisations: LinkedOrganisation[];
  others: Access[];
  history: Access[];
};
// remove: « Retirer » on someone to sort out, or unticking someone of a linked organisation
type Pending = { kind: "unlink"; organisation: LinkedOrganisation } | { kind: "remove"; person: Pick<Access, "userId" | "email"> } | null;

function Section({ title, action, children }: { title: string; action?: React.ReactNode; children: React.ReactNode }) {
  return (
    <section className="flex flex-col gap-2">
      <div className="flex min-h-7 items-center justify-between gap-2">
        <h4 className="eyebrow">{title}</h4>
        {action}
      </div>
      {children}
    </section>
  );
}

// A list whose choice acts at once: linking an organisation
function LinkSelect({ placeholder, options, disabled, onPick }: { placeholder: string; options: OrganisationRef[]; disabled: boolean; onPick: (id: number) => void }) {
  if (options.length === 0) return null;
  return (
    <select
      value=""
      disabled={disabled}
      onChange={(e) => e.target.value && onPick(Number(e.target.value))}
      aria-label={placeholder}
      className={`${SELECT_CLASS} py-1.5 text-sm text-content-secondary`}
    >
      <option value="" disabled>
        {placeholder}
      </option>
      {options.map((o) => (
        <option key={o.id} value={o.id}>
          {o.name}
        </option>
      ))}
    </select>
  );
}

function Person({ access }: { access: Access }) {
  return (
    <div className="min-w-0">
      <div className="flex flex-wrap items-center gap-2 text-sm font-medium">
        <span className="truncate">{access.name || access.email}</span>
        {!access.active && <StatusPill tone="neutral">Compte désactivé</StatusPill>}
      </div>
      <div className="truncate text-xs text-content-secondary">
        {access.email}
        {access.organisation ? ` · ${access.organisation}` : ""}
      </div>
    </div>
  );
}

type Props = {
  rangeId: number;
  organisations: OrganisationRef[]; // all of them: the ones to link are chosen among them
  readOnly: boolean;
  onChanged: () => void;
  onOpenFund: (fundId: number) => void;
  onAddFund?: () => void; // a new fund, in this range
  onDeleted?: () => void; // the range is gone: close its sheet
};

export function RangeSheet({ rangeId, organisations, readOnly, onChanged, onOpenFund, onAddFund, onDeleted }: Props) {
  const toast = useToast();
  const [range, setRange] = useState<Range | null>(null);
  const [pending, setPending] = useState<Pending>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [missing, setMissing] = useState(false);
  const [unfolded, setUnfolded] = useState<number | null>(null); // the organisation whose people show
  const [deleting, setDeleting] = useState<RangeToDelete>(null);

  const load = useCallback(async () => {
    const result = await api<Range>(`/admin/ranges/${rangeId}/access`);
    if (result.ok) setRange(result.data);
    else if (result.error === "not_found") setMissing(true);
    else setError(errorMessage(result.error));
  }, [rangeId]);
  useEffect(() => void load(), [load]);

  // Sends a change; a toast says how it went. true when it worked.
  async function run(path: string, body: unknown, done: string): Promise<boolean> {
    setBusy(true);
    const result = await api(path, body);
    setBusy(false);
    if (!result.ok) {
      toast(errorMessage(result.error), "error");
      return false;
    }
    toast(done);
    void load();
    onChanged();
    return true;
  }

  async function link(organisationId: number, side: Side) {
    const organisation = organisations.find((o) => o.id === organisationId);
    const done = side === "manager" ? `${organisation?.name ?? "La société"} gère la gamme` : `${organisation?.name ?? "L'organisation"} conseille la gamme`;
    if (await run(`/admin/ranges/${rangeId}/organisations`, { organisationId, side }, done)) setUnfolded(organisationId); // next: tick its people
  }

  // Ticking acts at once; unticking ends an access: confirmed first, as « Retirer »
  function follow(person: FollowerRow, yes: boolean) {
    if (!yes) return setPending({ kind: "remove", person });
    void run(`/admin/ranges/${rangeId}/followers`, { userId: person.userId }, `${person.email} suit la gamme`);
  }

  // The lead managers of the whole range, one star more or less
  function lead(person: FollowerRow, yes: boolean) {
    if (!range) return;
    const current = range.organisations.flatMap((o) => o.members.filter((m) => m.lead).map((m) => m.userId));
    const userIds = yes ? [...current, person.userId] : current.filter((id) => id !== person.userId);
    void run(`/admin/ranges/${rangeId}/leads`, { userIds }, yes ? `${person.email} est gérant principal` : `${person.email} n'est plus gérant principal`);
  }

  async function confirmPending() {
    if (!pending) return;
    if (pending.kind === "unlink") {
      await run(`/admin/ranges/${rangeId}/organisations/${pending.organisation.id}/remove`, {}, `${pending.organisation.name} n'est plus reliée à la gamme`);
    } else {
      await run(`/admin/ranges/${rangeId}/followers/${pending.person.userId}/remove`, {}, `${pending.person.email} ne suit plus la gamme`);
    }
    setPending(null);
  }

  if (missing) return <Alert>Cette gamme n'existe pas.</Alert>;
  if (!range) return error ? <Alert>{error}</Alert> : <Loading />;

  const linked = new Set(range.organisations.map((o) => o.id));
  const managers = range.organisations.filter((o) => o.side === "manager");
  const advisers = range.organisations.filter((o) => o.side === "adviser");
  const free = organisations.filter((o) => o.active && !linked.has(o.id));
  // En gestion: a management company only (a CGP firm does not manage funds); en conseil: any
  const companies = free.filter((o) => o.type === "management_company");

  // An organisation linked to the range: its name and how many of its people follow; a click unfolds them
  const organisationRow = (o: LinkedOrganisation) => {
    const people = o.members.filter((m) => m.active || m.following);
    const following = people.filter((m) => m.following).length;
    const open = unfolded === o.id;
    return (
      <li key={o.id} className="rounded-md border">
        <button
          type="button"
          onClick={() => setUnfolded(open ? null : o.id)}
          aria-expanded={open}
          className="flex w-full items-center gap-2 px-3 py-2 text-left text-sm transition-colors hover:bg-surface-hover"
        >
          <span className="min-w-0 flex-1 truncate font-medium">{o.name}</span>
          {!o.active && <StatusPill tone="neutral">Désactivée</StatusPill>}
          {o.side === "manager" && o.type !== "management_company" && <StatusPill tone="warning">Pas une société de gestion</StatusPill>}
          <span className={`shrink-0 text-xs tabular-nums ${following ? "text-content-secondary" : "text-theme-warning"}`}>
            {following}/{people.length}
          </span>
          {open ? <IoChevronDown className="h-4 w-4 shrink-0 text-content-muted" aria-hidden /> : <IoChevronForward className="h-4 w-4 shrink-0 text-content-muted" aria-hidden />}
        </button>
        {open && (
          <div className="flex flex-col gap-2 border-t px-3 py-2">
            <FollowerList
              people={o.members}
              side={o.side}
              today={range.today}
              readOnly={readOnly}
              busy={busy}
              onFollow={follow}
              onLead={o.side === "manager" ? lead : undefined}
            />
            {!readOnly && (
              <button type="button" onClick={() => setPending({ kind: "unlink", organisation: o })} className="self-start text-xs text-theme-error hover:underline">
                Retirer {o.name} de la gamme
              </button>
            )}
          </div>
        )}
      </li>
    );
  };

  return (
    <div className="flex flex-col gap-5">
      <InlineName
        name={range.name}
        label="Nom de la gamme"
        readOnly={readOnly}
        onSave={(name) => run(`/admin/ranges/${rangeId}`, { name }, "Gamme renommée")}
        menu={
          !readOnly && (
            <ActionMenu
              label="Plus d'actions sur la gamme"
              actions={[
                ...(onAddFund ? [{ label: "Ajouter un fonds", onClick: onAddFund }] : []),
                deleteRangeAction(range.funds.length, () => setDeleting({ id: range.id, name: range.name })),
              ]}
            />
          )
        }
      />

      <Section
        title={`Fonds · ${range.funds.length}`}
        action={
          !readOnly &&
          onAddFund && (
            <Button size="sm" variant="ghost" icon={<IoAdd className="h-4 w-4" aria-hidden />} onClick={onAddFund}>
              Ajouter
            </Button>
          )
        }
      >
        {range.funds.length === 0 ? (
          <p className="text-sm text-content-muted">Aucun fonds.</p>
        ) : (
          <ul className="flex flex-col">
            {range.funds.map((f) => (
              <li key={f.id}>
                <button
                  type="button"
                  onClick={() => onOpenFund(f.id)}
                  className="-mx-2 flex w-[calc(100%+1rem)] items-center justify-between gap-2 rounded-md px-2 py-1.5 text-left text-sm transition-colors hover:bg-surface-hover"
                >
                  <span className={`truncate ${f.active ? "" : "text-content-muted line-through"}`}>{f.name}</span>
                  <IoChevronForward className="h-4 w-4 shrink-0 text-content-muted" aria-hidden />
                </button>
              </li>
            ))}
          </ul>
        )}
      </Section>

      <Section title="Gestion">
        {managers.length > 0 ? (
          <ul className="flex flex-col gap-2">{managers.map(organisationRow)}</ul>
        ) : readOnly ? (
          <p className="text-sm text-theme-warning">Aucune société de gestion.</p>
        ) : companies.length === 0 ? (
          <p className="text-sm text-theme-warning">Aucune société de gestion à relier.</p>
        ) : (
          <LinkSelect placeholder="Choisir la société de gestion…" options={companies} disabled={busy} onPick={(id) => void link(id, "manager")} />
        )}
      </Section>

      <Section title="Conseil">
        {advisers.length > 0 && <ul className="flex flex-col gap-2">{advisers.map(organisationRow)}</ul>}
        {advisers.length === 0 && readOnly && <p className="text-sm text-content-muted">Aucune organisation.</p>}
        {!readOnly && <LinkSelect placeholder="Ajouter un conseiller…" options={free} disabled={busy} onPick={(id) => void link(id, "adviser")} />}
      </Section>

      {range.others.length > 0 && (
        <details className="rounded-md border border-theme-warning-border px-3 py-2">
          <summary className="cursor-pointer text-sm font-medium text-theme-warning">À régulariser · {range.others.length}</summary>
          <ul className="mt-2 flex flex-col divide-y divide-border/60">
            {range.others.map((a) => (
              <li key={a.accessId} className="flex items-center justify-between gap-2 py-2">
                <Person access={a} />
                {!readOnly && (
                  <Button size="sm" variant="outlined" color="danger" onClick={() => setPending({ kind: "remove", person: a })}>
                    Retirer
                  </Button>
                )}
              </li>
            ))}
          </ul>
        </details>
      )}

      {range.history.length > 0 && (
        <details>
          <summary className="eyebrow cursor-pointer">Accès passés · {range.history.length}</summary>
          <ul className="mt-2 flex flex-col divide-y divide-border/60">
            {range.history.map((h) => (
              <li key={h.accessId} className="flex flex-col gap-1 py-2 text-sm">
                <Person access={h} />
                <div className="text-xs text-content-secondary">
                  {SIDE_LABEL[h.side]} · du {frenchDay(h.startsOn)} au {frenchDay(h.endsOn)}
                  {h.endedBy && ` · retiré par ${h.endedBy} le ${parisTime(h.endedAt)}`}
                </div>
              </li>
            ))}
          </ul>
        </details>
      )}

      <DeleteRangeDialog
        range={deleting}
        onClose={() => setDeleting(null)}
        onDeleted={() => {
          onChanged();
          onDeleted?.();
        }}
      />
      <ConfirmDialog
        open={pending !== null}
        onClose={() => setPending(null)}
        onConfirm={() => void confirmPending()}
        busy={busy}
        title={pending?.kind === "unlink" ? "Retirer l'organisation" : "Retirer de la gamme"}
        confirmLabel="Retirer"
      >
        {pending?.kind === "unlink" ? (
          <>
            <strong>{pending.organisation.name}</strong> n'est plus reliée à <strong>{range.name}</strong> : ses{" "}
            {pending.organisation.members.filter((m) => m.following).length} membre(s) qui la suivent ne verront plus ses fonds à partir d'aujourd'hui. Leurs
            messages et documents restent, et leurs accès restent dans l'historique.
          </>
        ) : pending ? (
          <>
            <strong>{pending.person.email}</strong> ne verra plus les fonds de <strong>{range.name}</strong> à partir d'aujourd'hui. Ses messages et documents
            restent, et cet accès reste dans l'historique.
          </>
        ) : null}
      </ConfirmDialog>
    </div>
  );
}
