"use client";
// One account's sheet (docs/roles-and-rights.md): its facts, its name (a label: an administrator
// renames any account, their own included; the e-mail does not change), then what an administrator
// may change, never on their own account: its organisation (a user only; moving them ends their
// access and « Peut publier »), « Peut publier », a new activation link, deactivate or reactivate,
// each confirmed first. Used by the map of access and the list of accounts. Auditors read.
import { useState } from "react";
import { ACCOUNT_STATUS, ActivationLink, ROLE_LABEL, roleBadge, type ActivationLinkResult } from "@/entities/user";
import { api } from "@/shared/api";
import { errorMessage, parisTime } from "@/shared/lib";
import { Button, Check, ConfirmDialog, SelectField, SheetRow, StatusPill, useToast } from "@/shared/ui";
import { isUser, type Account, type OrganisationRef } from "../model/types";
import { InlineName } from "./InlineName";

type Pending =
  | { kind: "link" | "deactivate" | "reactivate" }
  | { kind: "move"; organisationId: number }
  | { kind: "publish"; canPublish: boolean }
  | null;

type Props = {
  account: Account;
  organisations: OrganisationRef[];
  meId: number;
  readOnly: boolean;
  onChanged: () => void;
  title?: boolean; // its name as a heading (the map's column); the list's sheet has its own
};

export function AccountSheet({ account, organisations, meId, readOnly, onChanged, title = false }: Props) {
  const toast = useToast();
  const [pending, setPending] = useState<Pending>(null);
  const [link, setLink] = useState<ActivationLinkResult | null>(null);
  const [busy, setBusy] = useState(false);
  const organisationName = (id: number | null) => organisations.find((o) => o.id === id)?.name ?? "—";
  const canChange = !readOnly && account.id !== meId;
  const name = account.name || account.email;

  async function rename(name: string): Promise<boolean> {
    const result = await api(`/admin/users/${account.id}/name`, { name });
    if (!result.ok) {
      toast(errorMessage(result.error), "error");
      return false;
    }
    toast("Nom modifié");
    onChanged();
    return true;
  }

  async function confirmPending() {
    if (!pending) return;
    setBusy(true);
    const result =
      pending.kind === "move"
        ? await api(`/admin/users/${account.id}/organisation`, { organisationId: pending.organisationId })
        : pending.kind === "link"
          ? await api<{ link: string; emailSent: boolean }>(`/admin/users/${account.id}/activation`, {})
          : pending.kind === "publish"
            ? await api(`/admin/users/${account.id}/can-publish`, { canPublish: pending.canPublish })
            : await api(`/admin/users/${account.id}/active`, { active: pending.kind === "reactivate" });
    setBusy(false);
    setPending(null);
    if (!result.ok) return toast(errorMessage(result.error), "error");
    if (pending.kind === "link") setLink({ email: account.email, ...(result.data as { link: string; emailSent: boolean }) });
    toast(
      pending.kind === "move"
        ? `${account.email} est dans ${organisationName(pending.organisationId)}`
        : pending.kind === "link"
          ? "Nouveau lien d'activation créé"
          : pending.kind === "publish"
            ? pending.canPublish
              ? `${account.email} peut publier`
              : `${account.email} ne peut plus publier`
            : pending.kind === "reactivate"
              ? `${account.email} est réactivé`
              : `${account.email} est désactivé`,
    );
    onChanged();
  }

  // The confirmation's title, button and colour, for what is about to happen
  const confirm =
    pending?.kind === "publish"
      ? pending.canPublish
        ? { title: "Autoriser à publier", label: "Autoriser", danger: false }
        : { title: "Retirer le droit de publier", label: "Retirer", danger: true }
      : pending?.kind === "reactivate"
        ? { title: "Réactiver le compte", label: "Réactiver", danger: false }
        : pending?.kind === "deactivate"
          ? { title: "Désactiver le compte", label: "Désactiver", danger: true }
          : pending?.kind === "move"
            ? { title: "Changer d'organisation", label: "Changer", danger: true }
            : { title: "Nouveau lien d'activation", label: "Créer le lien", danger: account.status !== "pending" };

  return (
    <div className="flex flex-col gap-4">
      {title && <h3 className="text-base font-medium">{account.name || account.email}</h3>}
      <dl className="divide-y divide-border/60">
        <SheetRow label="Nom">
          <InlineName name={account.name} label="Nom du compte" readOnly={readOnly} heading={false} onSave={rename} />
        </SheetRow>
        <SheetRow label="E-mail">{account.email}</SheetRow>
        <SheetRow label="Type">{roleBadge(account) ?? ROLE_LABEL.user}</SheetRow>
        <SheetRow label="Statut">
          <StatusPill tone={ACCOUNT_STATUS[account.status].tone}>{ACCOUNT_STATUS[account.status].label}</StatusPill>
        </SheetRow>
        {(!canChange || !isUser(account)) && <SheetRow label="Organisation">{organisationName(account.organisationId)}</SheetRow>}
        {(!canChange || account.isAuditor) && <SheetRow label="Peut publier">{account.canPublish ? "Oui" : "Non"}</SheetRow>}
        <SheetRow label="Dernière connexion">
          <span className="font-mono text-xs tabular-nums">{parisTime(account.lastLoginAt)}</span>
        </SheetRow>
        <SheetRow label="Créé le">
          <span className="font-mono text-xs tabular-nums">{parisTime(account.createdAt)}</span>
        </SheetRow>
      </dl>

      {canChange && (
        <div className="flex flex-col gap-4 border-t pt-4">
          {/* An administrator or an auditor belongs to none. Moving a user takes them off their ranges. */}
          {isUser(account) && (
            <SelectField
              label="Organisation"
              value={account.organisationId ?? ""}
              onChange={(e) => setPending({ kind: "move", organisationId: Number(e.target.value) })}
            >
              {account.organisationId === null && (
                <option value="" disabled>
                  À choisir
                </option>
              )}
              {organisations.map((o) => (
                <option key={o.id} value={o.id}>
                  {o.name}
                </option>
              ))}
            </SelectField>
          )}
          {/* Publications: usually the managers. Auditors change nothing, so never publish. */}
          {!account.isAuditor && (
            <Check checked={account.canPublish} label="Peut publier" onChange={(on) => setPending({ kind: "publish", canPublish: on })} />
          )}
          <div className="flex flex-wrap gap-2">
            {account.status === "deactivated" ? (
              <Button size="sm" variant="outlined" onClick={() => setPending({ kind: "reactivate" })}>
                Réactiver
              </Button>
            ) : (
              <>
                <Button size="sm" variant="outlined" onClick={() => setPending({ kind: "link" })}>
                  Nouveau lien d'activation
                </Button>
                <Button size="sm" variant="outlined" color="danger" onClick={() => setPending({ kind: "deactivate" })}>
                  Désactiver
                </Button>
              </>
            )}
          </div>
        </div>
      )}
      {link && <ActivationLink result={link} />}

      <ConfirmDialog
        open={pending !== null}
        onClose={() => setPending(null)}
        onConfirm={() => void confirmPending()}
        busy={busy}
        title={confirm.title}
        confirmLabel={confirm.label}
        danger={confirm.danger}
      >
        {pending?.kind === "move" ? (
          <>
            <strong>{account.email}</strong> passe dans <strong>{organisationName(pending.organisationId)}</strong>. Ses accès aux gammes se terminent
            aujourd'hui : tout ce que ce compte voyait venait de son ancienne organisation.
            {account.canPublish && " Il perd aussi « Peut publier » : un administrateur pourra le lui redonner."}
          </>
        ) : pending?.kind === "publish" ? (
          pending.canPublish ? (
            <>
              <strong>{name}</strong> pourra écrire et publier des communications, envoyées par e-mail à leurs destinataires, sans autre validation. Vous
              pourrez lui retirer ce droit à tout moment.
            </>
          ) : (
            <>
              <strong>{name}</strong> ne pourra plus écrire ni publier de communications. Ses publications en ligne restent ; ses brouillons restent aussi,
              sans pouvoir être publiés.
            </>
          )
        ) : pending?.kind === "reactivate" ? (
          <>
            <strong>{name}</strong> pourra de nouveau se connecter. Il ne suit aucune gamme : cochez-le sur celles qu'il doit suivre.
          </>
        ) : pending?.kind === "deactivate" ? (
          <>
            <strong>{account.email}</strong> perd l'accès immédiatement et ses sessions sont fermées. Il ne suit plus aucune gamme et perd son étoile de
            gérant principal. Rien n'est supprimé : le compte peut être réactivé, puis recoché sur ses gammes.
          </>
        ) : account.status === "pending" ? (
          <>
            Un nouveau lien d'activation remplace le précédent pour <strong>{account.email}</strong>.
          </>
        ) : (
          <>
            Le compte de <strong>{account.email}</strong> est remis à zéro : son mot de passe, son application d'authentification et ses codes de
            secours ne marcheront plus. Il devra réactiver son compte avec le nouveau lien.
          </>
        )}
      </ConfirmDialog>
    </div>
  );
}
