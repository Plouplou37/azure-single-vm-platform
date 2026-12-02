"use client";
// What a node of the map stands for, and what an administrator can do from there
// (docs/roles-and-rights.md):
// - a range of funds (« gamme »): its whole sheet (RangeSheet): name, funds, organisations, who
//   follows it, lead managers;
// - a fund of a range: its sheet (FundSheet): name, range, share classes, contacts;
// - an organisation under a range: who of its people follows it (to tick), its lead managers on the
//   manager side, and unlinking it;
// - someone following a range (a person under a range, or a range under a person): stopping it;
// - an organisation, a person: their sheet (OrganisationSheet, AccountSheet), and the ranges they
//   are linked to or follow.
// A fund, a range, an organisation or an account named here opens its own sheet (onOpen). Every
// action goes through the usual API routes (same checks, same audit trail). Auditors read.
import { useState } from "react";
import { FollowerList, LINK_LABEL, SIDE_LABEL, type FollowerRow } from "@/entities/fund";
import { AccountSheet, FundSheet, OrganisationSheet, RangeSheet, type Account, type CreateRequest } from "@/features/admin";
import { api } from "@/shared/api";
import { errorMessage } from "@/shared/lib";
import { Button, ConfirmDialog, Note, useToast } from "@/shared/ui";
import { followText, type MapData, type MapUser, type TreeNode } from "../model/tree";
import type { View } from "./EntityPanel";

// remove: « Retirer de la gamme » on someone following it, or unticking them under their organisation
type Pending =
  | { kind: "unlink"; rangeId: number; organisationId: number; label: string }
  | { kind: "remove"; rangeId: number; user: Pick<MapUser, "id" | "email">; label: string }
  | null;

function Row({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="flex flex-col gap-0.5">
      <dt className="eyebrow">{label}</dt>
      <dd className="break-words text-sm">{children}</dd>
    </div>
  );
}

function OpenButton({ onClick, children }: { onClick: () => void; children: React.ReactNode }) {
  return (
    <button type="button" onClick={onClick} className="text-link text-left">
      {children}
    </button>
  );
}

type Props = {
  node: TreeNode;
  data: MapData;
  accounts: Account[];
  meId: number;
  readOnly: boolean;
  onChanged: () => void;
  onOpen: (view: View) => void;
  onCreate: (request: CreateRequest) => void;
  onClosed: () => void; // what it showed is gone (a range deleted)
};

export function AccessDetail({ node, data, accounts, meId, readOnly, onChanged, onOpen, onCreate, onClosed }: Props) {
  const toast = useToast();
  const [pending, setPending] = useState<Pending>(null);
  const [busy, setBusy] = useState(false);
  const users = new Map(data.users.map((u) => [u.id, u]));
  const ranges = new Map(data.ranges.map((f) => [f.id, f]));
  const organisations = new Map(data.organisations.map((o) => [o.id, o]));
  const user = node.userId ? users.get(node.userId) : undefined;
  const range = node.rangeId ? ranges.get(node.rangeId) : undefined;
  const orgName = (id: number | null) => (id ? (organisations.get(id)?.name ?? "—") : "Aucune");
  const leadsOf = (rangeId: number) => data.accesses.filter((a) => a.rangeId === rangeId && a.side === "manager" && a.lead);

  async function send(path: string, body: unknown, done: string) {
    setBusy(true);
    const result = await api(path, body);
    setBusy(false);
    if (!result.ok) return toast(errorMessage(result.error), "error");
    toast(done);
    onChanged();
  }

  async function confirmPending() {
    if (!pending) return;
    if (pending.kind === "unlink") {
      await send(`/admin/ranges/${pending.rangeId}/organisations/${pending.organisationId}/remove`, {}, `${pending.label} n'est plus reliée à la gamme`);
    } else {
      await send(`/admin/ranges/${pending.rangeId}/followers/${pending.user.id}/remove`, {}, `${pending.user.email} ne suit plus la gamme`);
    }
    setPending(null);
  }

  let content: React.ReactNode = null;

  if (node.access && user && range) {
    // Someone following a range
    const a = node.access;
    content = (
      <>
        <h3 className="text-base font-medium">{user.name || user.email}</h3>
        <dl className="flex flex-col gap-3">
          <Row label="Gamme">
            <OpenButton onClick={() => onOpen({ kind: "range", id: range.id })}>{range.name}</OpenButton>
          </Row>
          <Row label="Organisation">{orgName(user.organisationId)}</Row>
          <Row label="Sur cette gamme">{followText(a)}</Row>
        </dl>
        {node.flags.unlinked && (
          <Note className="text-xs">Son organisation n'est pas reliée à cette gamme de ce côté : un accès donné avant les organisations, à régulariser.</Note>
        )}
        {!user.active && <Note className="text-xs">Ce compte est désactivé : il ne voit rien.</Note>}
        <div className="flex flex-wrap gap-2">
          <Button size="sm" variant="outlined" onClick={() => onOpen({ kind: "account", id: user.id })}>
            Fiche du compte
          </Button>
          {!readOnly && (
            <Button size="sm" variant="outlined" color="danger" onClick={() => setPending({ kind: "remove", rangeId: range.id, user, label: range.name })}>
              Retirer de la gamme
            </Button>
          )}
        </div>
      </>
    );
  } else if (node.kind === "organisation" && range && node.organisationId) {
    // An organisation linked to a range: who of its people follows it
    const side = node.side!;
    const people: FollowerRow[] = data.users
      .filter((u) => u.organisationId === node.organisationId && !u.isAdmin && !u.isAuditor)
      .map((u) => {
        const a = data.accesses.find((x) => x.rangeId === range.id && x.userId === u.id && x.side === side);
        return { userId: u.id, name: u.name, email: u.email, active: u.active, following: a !== undefined, lead: a?.lead ?? false };
      });
    // Ticking acts at once; unticking ends an access: confirmed first, as « Retirer de la gamme »
    const follow = (p: FollowerRow, yes: boolean) =>
      yes
        ? void send(`/admin/ranges/${range.id}/followers`, { userId: p.userId }, `${p.email} suit ${range.name}`)
        : setPending({ kind: "remove", rangeId: range.id, user: { id: p.userId, email: p.email }, label: range.name });
    const lead = (p: FollowerRow, yes: boolean) => {
      const current = leadsOf(range.id).map((a) => a.userId);
      const userIds = yes ? [...current, p.userId] : current.filter((id) => id !== p.userId);
      void send(`/admin/ranges/${range.id}/leads`, { userIds }, yes ? `${p.email} est gérant principal` : `${p.email} n'est plus gérant principal`);
    };
    content = (
      <>
        <h3 className="text-base font-medium">{node.label}</h3>
        <dl className="flex flex-col gap-3">
          <Row label="Gamme">
            <OpenButton onClick={() => onOpen({ kind: "range", id: range.id })}>{range.name}</OpenButton>
          </Row>
          <Row label="Rôle sur la gamme">{LINK_LABEL[side]}</Row>
        </dl>
        <div className="flex flex-col gap-2">
          <h4 className="eyebrow">Qui suit la gamme</h4>
          <FollowerList people={people} side={side} today={data.today} readOnly={readOnly} busy={busy} onFollow={follow} onLead={side === "manager" ? lead : undefined} />
        </div>
        <div className="flex flex-wrap gap-2">
          <Button size="sm" variant="outlined" onClick={() => onOpen({ kind: "organisation", id: node.organisationId! })}>
            Fiche de l'organisation
          </Button>
          {!readOnly && (
            <Button
              size="sm"
              variant="outlined"
              color="danger"
              onClick={() => setPending({ kind: "unlink", rangeId: range.id, organisationId: node.organisationId!, label: node.label })}
            >
              Retirer de la gamme
            </Button>
          )}
        </div>
      </>
    );
  } else if (node.kind === "organisation" && range) {
    // The people following a range outside its linked organisations
    content = (
      <>
        <h3 className="text-base font-medium">{node.label}</h3>
        <Note className="text-xs">
          Ces personnes suivent {range.name} sans que leur organisation y soit reliée de ce côté : des accès donnés avant les organisations. Reliez leur
          organisation à la gamme, ou retirez-les.
        </Note>
        <Button size="sm" variant="outlined" className="self-start" onClick={() => onOpen({ kind: "range", id: range.id })}>
          Ouvrir la gamme
        </Button>
      </>
    );
  } else if (node.kind === "fund" && node.fundId) {
    content = (
      <FundSheet
        key={node.fundId}
        fundId={node.fundId}
        ranges={data.ranges.map((r) => ({ id: r.id, name: r.name }))}
        readOnly={readOnly}
        onChanged={onChanged}
        onOpenRange={(id) => onOpen({ kind: "range", id })}
      />
    );
  } else if (node.kind === "range" && range) {
    content = (
      <RangeSheet
        rangeId={range.id}
        organisations={data.organisations}
        readOnly={readOnly}
        onChanged={onChanged}
        onOpenFund={(id) => onOpen({ kind: "fund", id })}
        onAddFund={() => onCreate({ kind: "fund", rangeId: range.id })}
        onDeleted={onClosed}
      />
    );
  } else if (node.kind === "person" && user) {
    const accesses = data.accesses.filter((a) => a.userId === user.id);
    const account = accounts.find((a) => a.id === user.id);
    content = (
      <>
        <h3 className="text-base font-medium">{user.name || user.email}</h3>
        <dl className="flex flex-col gap-3">
          <Row label="Gammes suivies">
            {accesses.length === 0 ? (
              user.isAdmin || user.isAuditor ? (
                "Voit tous les fonds par son rôle, sans en suivre."
              ) : (
                "Aucune : ce compte ne voit aucun fonds."
              )
            ) : (
              <ul className="flex flex-col gap-0.5">
                {accesses.map((a) => (
                  <li key={a.accessId}>
                    <OpenButton onClick={() => onOpen({ kind: "range", id: a.rangeId })}>{ranges.get(a.rangeId)?.name}</OpenButton>{" "}
                    <span className="text-content-secondary">· {followText(a)}</span>
                  </li>
                ))}
              </ul>
            )}
          </Row>
        </dl>
        {account && <AccountSheet account={account} organisations={data.organisations} meId={meId} readOnly={readOnly} onChanged={onChanged} />}
      </>
    );
  } else if (node.kind === "organisation") {
    const org = node.organisationId ? organisations.get(node.organisationId) : undefined;
    const links = org ? data.links.filter((l) => l.organisationId === org.id) : [];
    const members = org ? data.users.filter((u) => u.organisationId === org.id && u.active).length : 0;
    content = (
      <>
        <h3 className="text-base font-medium">{node.label}</h3>
        {org ? (
          <>
            <dl className="flex flex-col gap-3">
              <Row label="Gammes">
                {links.length === 0 ? (
                  "Reliée à aucune gamme"
                ) : (
                  <ul className="flex flex-col gap-0.5">
                    {links.map((l) => (
                      <li key={l.rangeId}>
                        <OpenButton onClick={() => onOpen({ kind: "range", id: l.rangeId })}>{ranges.get(l.rangeId)?.name}</OpenButton>{" "}
                        <span className="text-content-secondary">· {SIDE_LABEL[l.side].toLowerCase()}</span>
                      </li>
                    ))}
                  </ul>
                )}
              </Row>
            </dl>
            <OrganisationSheet
              organisation={org}
              members={members}
              readOnly={readOnly}
              onChanged={onChanged}
              onAddAccount={() => onCreate({ kind: "account", organisationId: org.id })}
            />
          </>
        ) : (
          <p className="text-sm text-content-secondary">Les administrateurs et les auditeurs n'appartiennent à aucune organisation.</p>
        )}
      </>
    );
  }

  return (
    <div className="flex flex-col gap-4">
      {content}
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
            <strong>{pending.label}</strong> n'est plus reliée à la gamme : ceux de ses membres qui la suivent ne verront plus ses fonds à partir d'aujourd'hui.
            Leurs messages et documents restent, et leurs accès restent dans l'historique.
          </>
        ) : pending?.kind === "remove" ? (
          <>
            <strong>{pending.user.email}</strong> ne verra plus les fonds de <strong>{pending.label}</strong> à partir d'aujourd'hui. Ses messages et documents
            restent, et cet accès reste dans l'historique.
          </>
        ) : null}
      </ConfirmDialog>
    </div>
  );
}
