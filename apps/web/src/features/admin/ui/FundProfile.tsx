"use client";
// A fund's profile, in its sheet (FundSheet): its share classes (name, ISIN, currency, Bloomberg
// ticker; closed, never deleted) and its contacts (people who need not have an account). A fund is
// known by its name: no code of its own. Its lead managers are its range's (RangeSheet). Every
// change is recorded in the audit trail. Auditors see it, change nothing.
import { useState, type FormEvent } from "react";
import { IoMailOutline, IoCallOutline } from "react-icons/io5";
import { shareClassLabel, ShareClassList, type FundContact, type ShareClass } from "@/entities/fund";
import { api } from "@/shared/api";
import { errorMessage } from "@/shared/lib";
import { Alert, Button, ConfirmDialog, Dialog, EmptyState, TextField, useToast } from "@/shared/ui";

export type FundProfileData = { id: number; shareClasses: ShareClass[]; contacts: FundContact[] };

type Editing = { contact: FundContact | null } | null; // contact null: a new one
type EditingShareClass = { shareClass: ShareClass | null } | null; // shareClass null: a new one

const shareClassBody = (s: Pick<ShareClass, "name" | "isin" | "bloombergTicker" | "currency" | "active">) => ({
  name: s.name,
  isin: s.isin,
  bloombergTicker: s.bloombergTicker,
  currency: s.currency,
  active: s.active,
});

export function FundProfile({ fund, readOnly, onChange }: { fund: FundProfileData; readOnly: boolean; onChange: () => void }) {
  const toast = useToast();
  const [editing, setEditing] = useState<Editing>(null);
  const [editingShareClass, setEditingShareClass] = useState<EditingShareClass>(null);
  const [editError, setEditError] = useState("");
  const [removing, setRemoving] = useState<FundContact | null>(null);
  const [closing, setClosing] = useState<ShareClass | null>(null);
  const [busy, setBusy] = useState(false);

  async function saveShareClass(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!editingShareClass) return;
    const form = new FormData(event.currentTarget);
    const current = editingShareClass.shareClass;
    const body = {
      name: form.get("name"),
      isin: form.get("isin"),
      bloombergTicker: form.get("bloombergTicker"),
      currency: form.get("currency"),
      active: current ? current.active : true,
    };
    setBusy(true);
    setEditError("");
    const result = current
      ? await api(`/admin/funds/${fund.id}/share-classes/${current.id}`, body)
      : await api(`/admin/funds/${fund.id}/share-classes`, body);
    setBusy(false);
    if (!result.ok) return setEditError(errorMessage(result.error));
    setEditingShareClass(null);
    toast(current ? "Part modifiée" : "Part ajoutée");
    onChange();
  }

  // Close a share class (it stays on the fund's page, marked closed), or open it again
  async function toggleShareClass(s: ShareClass) {
    setBusy(true);
    const result = await api(`/admin/funds/${fund.id}/share-classes/${s.id}`, shareClassBody({ ...s, active: !s.active }));
    setBusy(false);
    if (!result.ok) return toast(errorMessage(result.error), "error");
    toast(s.active ? `${shareClassLabel(s)} fermée` : `${shareClassLabel(s)} rouverte`);
    onChange();
  }

  // Closing is confirmed first; reopening acts at once
  async function closeShareClass() {
    if (!closing) return;
    await toggleShareClass(closing);
    setClosing(null);
  }

  async function saveContact(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!editing) return;
    const form = new FormData(event.currentTarget);
    const body = { name: form.get("name"), role: form.get("role"), email: form.get("email"), phone: form.get("phone") };
    setBusy(true);
    setEditError("");
    const result = editing.contact
      ? await api(`/admin/funds/${fund.id}/contacts/${editing.contact.id}`, body)
      : await api(`/admin/funds/${fund.id}/contacts`, body);
    setBusy(false);
    if (!result.ok) return setEditError(errorMessage(result.error));
    setEditing(null);
    toast(editing.contact ? "Contact modifié" : "Contact ajouté");
    onChange();
  }

  async function removeContact() {
    if (!removing) return;
    setBusy(true);
    const result = await api(`/admin/funds/${fund.id}/contacts/${removing.id}/delete`, {});
    setBusy(false);
    setRemoving(null);
    if (!result.ok) return toast(errorMessage(result.error), "error");
    toast("Contact supprimé");
    onChange();
  }

  return (
    <>
      <div className="flex flex-col gap-2 border-t pt-4">
        <div className="flex items-center justify-between gap-3">
          <h3 className="eyebrow">Parts</h3>
          {!readOnly && (
            <Button
              size="sm"
              variant="outlined"
              onClick={() => {
                setEditError("");
                setEditingShareClass({ shareClass: null });
              }}
            >
              Ajouter une part
            </Button>
          )}
        </div>
        {fund.shareClasses.length === 0 ? (
          <EmptyState>Aucune part renseignée.</EmptyState>
        ) : (
          <ShareClassList
            shareClasses={fund.shareClasses}
            actions={
              readOnly
                ? undefined
                : (s) => (
                    <>
                      <Button
                        size="sm"
                        variant="outlined"
                        onClick={() => {
                          setEditError("");
                          setEditingShareClass({ shareClass: s });
                        }}
                      >
                        Modifier
                      </Button>
                      <Button size="sm" variant="outlined" disabled={busy} onClick={() => (s.active ? setClosing(s) : void toggleShareClass(s))}>
                        {s.active ? "Fermer" : "Rouvrir"}
                      </Button>
                    </>
                  )
            }
          />
        )}
      </div>

      <div className="flex flex-col gap-2 border-t pt-4">
        <div className="flex items-center justify-between gap-3">
          <h3 className="eyebrow">Contacts</h3>
          {!readOnly && (
            <Button
              size="sm"
              variant="outlined"
              onClick={() => {
                setEditError("");
                setEditing({ contact: null });
              }}
            >
              Ajouter un contact
            </Button>
          )}
        </div>
        {fund.contacts.length === 0 ? (
          <EmptyState>Aucun contact renseigné.</EmptyState>
        ) : (
          <ul className="-my-1 divide-y divide-border/60">
            {fund.contacts.map((c) => (
              <li key={c.id} className="flex flex-col gap-2 py-2.5 sm:flex-row sm:items-center sm:justify-between">
                <div className="min-w-0 text-sm">
                  <p className="font-medium">
                    {c.name}
                    {c.role && <span className="font-normal text-content-secondary"> · {c.role}</span>}
                  </p>
                  <p className="flex flex-wrap gap-x-3 text-xs text-content-secondary">
                    {c.email && (
                      <span className="inline-flex items-center gap-1">
                        <IoMailOutline className="h-3.5 w-3.5" aria-hidden />
                        {c.email}
                      </span>
                    )}
                    {c.phone && (
                      <span className="inline-flex items-center gap-1">
                        <IoCallOutline className="h-3.5 w-3.5" aria-hidden />
                        {c.phone}
                      </span>
                    )}
                  </p>
                </div>
                {!readOnly && (
                  <div className="flex shrink-0 gap-2">
                    <Button
                      size="sm"
                      variant="outlined"
                      onClick={() => {
                        setEditError("");
                        setEditing({ contact: c });
                      }}
                    >
                      Modifier
                    </Button>
                    <Button size="sm" variant="outlined" color="danger" onClick={() => setRemoving(c)}>
                      Supprimer
                    </Button>
                  </div>
                )}
              </li>
            ))}
          </ul>
        )}
      </div>

      <Dialog
        open={editingShareClass !== null}
        onClose={() => !busy && setEditingShareClass(null)}
        title={editingShareClass?.shareClass ? `Modifier la ${shareClassLabel(editingShareClass.shareClass)}` : "Nouvelle part"}
        actions={
          <>
            <Button variant="outlined" onClick={() => setEditingShareClass(null)} disabled={busy} fullWidth className="sm:w-auto">
              Annuler
            </Button>
            <Button type="submit" form="fund-share-class" busy={busy} fullWidth className="sm:w-auto">
              Enregistrer
            </Button>
          </>
        }
      >
        <form id="fund-share-class" onSubmit={saveShareClass} className="flex flex-col gap-4" key={editingShareClass?.shareClass?.id ?? "new"}>
          <Alert>{editError}</Alert>
          <TextField label="Libellé" name="name" maxLength={50} defaultValue={editingShareClass?.shareClass?.name ?? ""} placeholder="A, I, S…" />
          <TextField
            label="Code ISIN"
            name="isin"
            maxLength={20}
            defaultValue={editingShareClass?.shareClass?.isin ?? ""}
            placeholder="FR0010148007"
            autoCapitalize="characters"
            spellCheck={false}
          />
          <TextField
            label="Devise"
            name="currency"
            maxLength={3}
            defaultValue={editingShareClass?.shareClass?.currency ?? "EUR"}
            placeholder="EUR"
            autoCapitalize="characters"
            spellCheck={false}
          />
          <TextField
            label="Ticker Bloomberg"
            name="bloombergTicker"
            required={false}
            maxLength={40}
            defaultValue={editingShareClass?.shareClass?.bloombergTicker ?? ""}
            placeholder="SANMAXA FP Equity"
            spellCheck={false}
          />
        </form>
      </Dialog>

      <Dialog
        open={editing !== null}
        onClose={() => !busy && setEditing(null)}
        title={editing?.contact ? "Modifier le contact" : "Nouveau contact"}
        actions={
          <>
            <Button variant="outlined" onClick={() => setEditing(null)} disabled={busy} fullWidth className="sm:w-auto">
              Annuler
            </Button>
            <Button type="submit" form="fund-contact" busy={busy} fullWidth className="sm:w-auto">
              Enregistrer
            </Button>
          </>
        }
      >
        <form id="fund-contact" onSubmit={saveContact} className="flex flex-col gap-4" key={editing?.contact?.id ?? "new"}>
          <Alert>{editError}</Alert>
          <TextField label="Nom" name="name" maxLength={200} defaultValue={editing?.contact?.name ?? ""} placeholder="Marie Dupont, ou Banque X" />
          <TextField label="Rôle" name="role" required={false} maxLength={100} defaultValue={editing?.contact?.role ?? ""} placeholder="Dépositaire, interlocuteur du client…" />
          <TextField label="Adresse e-mail" name="email" type="email" required={false} maxLength={254} defaultValue={editing?.contact?.email ?? ""} />
          <TextField label="Téléphone" name="phone" type="tel" required={false} maxLength={40} defaultValue={editing?.contact?.phone ?? ""} />
        </form>
      </Dialog>

      <ConfirmDialog
        open={removing !== null}
        onClose={() => setRemoving(null)}
        onConfirm={() => void removeContact()}
        busy={busy}
        title="Supprimer le contact"
        confirmLabel="Supprimer"
      >
        <strong>{removing?.name}</strong> disparaît de la fiche du fonds. La suppression est notée dans le journal d'audit. Cette suppression est
        définitive.
      </ConfirmDialog>

      <ConfirmDialog
        open={closing !== null}
        onClose={() => setClosing(null)}
        onConfirm={() => void closeShareClass()}
        busy={busy}
        title="Fermer la part"
        confirmLabel="Fermer"
      >
        <strong>
          {closing && shareClassLabel(closing)} · {closing?.isin}
        </strong>{" "}
        ne pourra plus être choisie pour un nouveau document officiel. Les documents qui la portent la gardent. Vous pourrez la rouvrir.
      </ConfirmDialog>
    </>
  );
}
