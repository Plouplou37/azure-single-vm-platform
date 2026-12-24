"use client";
// One organisation's sheet: a CGP firm or a management company (the one running the platform
// included). Rename it, change its type, deactivate it (its accounts can no longer sign in;
// nothing deleted) or reactivate it. What it is linked to and who of it follows what: the map.
// Auditors read.
import { useState, type FormEvent } from "react";
import { ORGANISATION_TYPE_LABEL, type OrganisationType } from "@/entities/organisation";
import { api } from "@/shared/api";
import { errorMessage } from "@/shared/lib";
import { Alert, Button, ConfirmDialog, SelectField, SheetRow, StatusPill, TextField, useToast } from "@/shared/ui";
import type { OrganisationRef } from "../model/types";

const TYPES = Object.entries(ORGANISATION_TYPE_LABEL) as [OrganisationType, string][];

export function TypeOptions() {
  return (
    <>
      {TYPES.map(([value, label]) => (
        <option key={value} value={value}>
          {label}
        </option>
      ))}
    </>
  );
}

// What is about to happen, once confirmed: a new type (with the name in the form), or its state
type Pending = { kind: "deactivate" | "reactivate" } | { kind: "type"; name: string; type: OrganisationType } | null;

type Props = {
  organisation: OrganisationRef;
  members: number; // its active accounts
  readOnly: boolean;
  onChanged: () => void;
  onAddAccount?: () => void; // a new account, in this organisation
};

export function OrganisationSheet({ organisation, members, readOnly, onChanged, onAddAccount }: Props) {
  const toast = useToast();
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [pending, setPending] = useState<Pending>(null);

  // A new type changes which side of a range it may be linked on: confirmed first. A new name alone is saved at once.
  function update(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const change = { name: String(form.get("name") ?? ""), type: String(form.get("type")) as OrganisationType };
    if (change.type !== organisation.type) setPending({ kind: "type", ...change });
    else void save(change);
  }

  async function save(change: { name: string; type: OrganisationType }) {
    setBusy(true);
    setError("");
    const result = await api(`/admin/organisations/${organisation.id}`, change);
    setBusy(false);
    setPending(null);
    if (!result.ok) return setError(errorMessage(result.error));
    toast("Organisation modifiée");
    onChanged();
  }

  async function setActive(active: boolean) {
    setBusy(true);
    const result = await api(`/admin/organisations/${organisation.id}/active`, { active });
    setBusy(false);
    setPending(null);
    if (!result.ok) return toast(errorMessage(result.error), "error");
    toast(active ? `${organisation.name} est réactivée` : `${organisation.name} est désactivée`);
    onChanged();
  }

  function confirmPending() {
    if (!pending) return;
    if (pending.kind === "type") void save({ name: pending.name, type: pending.type });
    else void setActive(pending.kind === "reactivate");
  }

  return (
    <div className="flex flex-col gap-4">
      <dl className="divide-y divide-border/60">
        {readOnly && <SheetRow label="Type">{ORGANISATION_TYPE_LABEL[organisation.type as OrganisationType] ?? organisation.type}</SheetRow>}
        <SheetRow label="Statut">
          {organisation.active ? <StatusPill tone="success">Active</StatusPill> : <StatusPill tone="neutral">Désactivée</StatusPill>}
        </SheetRow>
        <SheetRow label="Comptes actifs">
          <span className="tabular-nums">{members}</span>
        </SheetRow>
      </dl>
      {!readOnly && (
        <>
          {/* key: the fields start again from the organisation shown */}
          <form key={`${organisation.id}-${organisation.name}-${organisation.type}`} onSubmit={update} className="flex flex-col gap-4 border-t pt-4">
            <TextField label="Nom" name="name" defaultValue={organisation.name} maxLength={200} />
            <SelectField label="Type" name="type" defaultValue={organisation.type}>
              <TypeOptions />
            </SelectField>
            <Alert>{error}</Alert>
            <Button type="submit" busy={busy && pending === null}>
              Enregistrer
            </Button>
          </form>
          <div className="flex flex-wrap gap-2 border-t pt-4">
            {onAddAccount && organisation.active && (
              <Button size="sm" variant="outlined" onClick={onAddAccount}>
                Ajouter un compte
              </Button>
            )}
            {organisation.active ? (
              <Button size="sm" variant="outlined" color="danger" onClick={() => setPending({ kind: "deactivate" })}>
                Désactiver l'organisation
              </Button>
            ) : (
              <Button size="sm" variant="outlined" onClick={() => setPending({ kind: "reactivate" })}>
                Réactiver l'organisation
              </Button>
            )}
          </div>
        </>
      )}
      <ConfirmDialog
        open={pending !== null}
        onClose={() => setPending(null)}
        onConfirm={confirmPending}
        busy={busy}
        title={
          pending?.kind === "type" ? "Changer le type de l'organisation" : pending?.kind === "reactivate" ? "Réactiver l'organisation" : "Désactiver l'organisation"
        }
        confirmLabel={pending?.kind === "type" ? "Changer" : pending?.kind === "reactivate" ? "Réactiver" : "Désactiver"}
        danger={pending?.kind !== "reactivate"}
      >
        {pending?.kind === "type" ? (
          pending.type === "management_company" ? (
            <>
              <strong>{organisation.name}</strong> devient une société de gestion : elle pourra gérer une gamme.
            </>
          ) : (
            <>
              <strong>{organisation.name}</strong> devient un cabinet de CGP : elle ne pourra plus être liée à une gamme qu'en conseil.
            </>
          )
        ) : pending?.kind === "reactivate" ? (
          <>
            Les comptes actifs de <strong>{organisation.name}</strong> pourront de nouveau se connecter, et retrouvent les gammes qu'ils suivaient.
          </>
        ) : (
          <>
            Les comptes de <strong>{organisation.name}</strong> sont déconnectés et ne peuvent plus se connecter. Rien n'est supprimé : l'organisation peut
            être réactivée, et ses comptes retrouvent alors leurs accès.
          </>
        )}
      </ConfirmDialog>
    </div>
  );
}
