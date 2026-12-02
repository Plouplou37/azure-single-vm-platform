"use client";
// The dialogs of an official document: change it (title, date, share class; its category, moving
// it, for the fund's lead managers and the administrators), replace it by a new version, and name
// a category of the fund's own. The API checks every right again.
import { useId, useRef, useState, type FormEvent } from "react";
import { IoAttach } from "react-icons/io5";
import { ACCEPT, fileProblem, FORMATS_TEXT, type Attachment } from "@/entities/document";
import type { DocumentCategory, OfficialDocument, OfficialShareClass } from "@/entities/official-document";
import { api, uploadFile } from "@/shared/api";
import { errorMessage } from "@/shared/lib";
import { Alert, Button, ConfirmDialog, Dialog, Note, SelectField, Spinner, TextField, useToast } from "@/shared/ui";

type Common = { fundId: number; onClose: () => void; onDone: () => void };

function Actions({ onClose, busy, form, label, disabled }: { onClose: () => void; busy: boolean; form: string; label: string; disabled?: boolean }) {
  return (
    <>
      <Button variant="outlined" onClick={onClose} disabled={busy} fullWidth className="sm:w-auto">
        Annuler
      </Button>
      <Button type="submit" form={form} busy={busy} disabled={disabled} fullWidth className="sm:w-auto">
        {label}
      </Button>
    </>
  );
}

// Title, date, share class; the category (a move) for organisers only
export function EditDialog({
  fundId,
  document: d,
  categories,
  shareClasses,
  canDeposit,
  canOrganise,
  onClose,
  onDone,
}: Common & { document: OfficialDocument; categories: DocumentCategory[]; shareClasses: OfficialShareClass[]; canDeposit: boolean; canOrganise: boolean }) {
  const toast = useToast();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const body: Record<string, unknown> = {};
    // Title, date and share class: the managers following the fund; an administrator only moves it
    if (canDeposit) {
      body.title = form.get("title");
      body.asOf = form.get("asOf");
      if (shareClasses.length) body.shareClassId = form.get("shareClassId") ? Number(form.get("shareClassId")) : null;
    }
    if (canOrganise) body.categoryId = Number(form.get("categoryId"));
    setBusy(true);
    setError("");
    const result = await api(`/funds/${fundId}/official-documents/${d.id}`, body);
    setBusy(false);
    if (!result.ok) return setError(errorMessage(result.error));
    toast("Document modifié");
    onDone();
    onClose();
  }

  // A category no longer in use stays offered while it is this document's
  const choices = categories.filter((c) => c.active || c.id === d.categoryId);
  return (
    <Dialog
      open
      onClose={() => !busy && onClose()}
      title={canDeposit ? "Modifier le document" : "Déplacer le document"}
      actions={<Actions onClose={onClose} busy={busy} form="edit-official" label="Enregistrer" />}
    >
      <form id="edit-official" onSubmit={save} className="flex flex-col gap-4">
        <Alert>{error}</Alert>
        {canDeposit && <TextField label="Titre" name="title" maxLength={200} defaultValue={d.title} />}
        {canDeposit && <TextField label="Date du document" name="asOf" type="date" defaultValue={d.asOf} />}
        {canDeposit && shareClasses.length > 0 && (
          <SelectField label="Part" name="shareClassId" required={false} defaultValue={d.shareClassId ? String(d.shareClassId) : ""}>
            <option value="">Toutes les parts</option>
            {shareClasses
              .filter((s) => s.active || s.id === d.shareClassId)
              .map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name} · {s.isin}
                </option>
              ))}
          </SelectField>
        )}
        {canOrganise && (
          <SelectField label="Catégorie" name="categoryId" defaultValue={String(d.categoryId)}>
            {choices.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
          </SelectField>
        )}
        {!canOrganise && <Note className="text-xs">Pour le changer de catégorie, demandez à un gérant principal du fonds.</Note>}
      </form>
    </Dialog>
  );
}

// A new version: one file, sent at once (antivirus), which takes the place of the document
export function ReplaceDialog({ fundId, document: d, today, onClose, onDone }: Common & { document: OfficialDocument; today: string }) {
  const toast = useToast();
  const inputId = useId();
  const input = useRef<HTMLInputElement>(null);
  const [file, setFile] = useState<{ name: string; progress: number; id?: number; error?: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  function choose(chosen: File | undefined) {
    if (!chosen) return;
    const problem = fileProblem(chosen);
    setFile({ name: chosen.name, progress: 0, ...(problem ? { error: problem } : {}) });
    if (problem) return;
    void uploadFile<Attachment>(`/documents?fund=${fundId}&name=${encodeURIComponent(chosen.name)}`, chosen, (progress) =>
      setFile((f) => (f ? { ...f, progress } : f)),
    ).then((result) => setFile((f) => (f ? (result.ok ? { ...f, id: result.data.id, progress: 1 } : { ...f, error: errorMessage(result.error) }) : f)));
    if (input.current) input.current.value = "";
  }

  async function replace(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!file?.id) return;
    const form = new FormData(event.currentTarget);
    setBusy(true);
    setError("");
    const result = await api(`/funds/${fundId}/official-documents/${d.id}/replace`, { documentId: file.id, title: form.get("title"), asOf: form.get("asOf") });
    setBusy(false);
    if (!result.ok) return setError(errorMessage(result.error));
    toast("Nouvelle version publiée");
    onDone();
    onClose();
  }

  return (
    <Dialog
      open
      onClose={() => !busy && onClose()}
      title="Remplacer par une nouvelle version"
      actions={<Actions onClose={onClose} busy={busy} form="replace-official" label="Remplacer" disabled={!file?.id} />}
    >
      <form
        id="replace-official"
        onSubmit={replace}
        className="flex flex-col gap-4"
        onDragOver={(e) => {
          if (!e.dataTransfer.types.includes("Files")) return;
          e.preventDefault();
          e.stopPropagation();
        }}
        onDrop={(e) => {
          if (e.dataTransfer.files.length === 0) return;
          e.preventDefault();
          e.stopPropagation(); // the new version: the list behind must not open a deposit
          choose(e.dataTransfer.files[0]);
        }}
      >
        <Alert>{error}</Alert>
        <Note className="text-xs">
          La version actuelle, « {d.title} », est archivée : elle reste dans l'historique, visible des gérants. La nouvelle garde sa catégorie et sa part.
        </Note>
        <div className="flex flex-col gap-1.5">
          <label
            htmlFor={inputId}
            className="inline-flex min-h-9 cursor-pointer items-center gap-1.5 self-start rounded-md border px-3 text-sm font-medium transition-colors hover:border-bleu-atlantis/60 hover:text-bleu-atlantis"
          >
            <IoAttach className="h-4 w-4" aria-hidden />
            {file ? "Choisir un autre fichier" : "Choisir le fichier, ou le glisser ici"}
          </label>
          <input ref={input} id={inputId} type="file" accept={ACCEPT} onChange={(e) => choose(e.target.files?.[0])} className="sr-only" />
          {file ? (
            <p className={`flex items-center gap-2 text-sm ${file.error ? "text-theme-error" : ""}`}>
              {!file.id && !file.error && <Spinner className="h-4 w-4" />}
              <span className="truncate">{file.error ?? file.name}</span>
            </p>
          ) : (
            <span className="text-xs text-content-muted">{FORMATS_TEXT}</span>
          )}
        </div>
        <TextField label="Titre" name="title" maxLength={200} defaultValue={d.title} />
        <TextField label="Date du document" name="asOf" type="date" defaultValue={today} />
      </form>
    </Dialog>
  );
}

// A category of the fund's own: create one, or rename / deactivate / reactivate it
export function CategoryDialog({ fundId, category, onClose, onDone }: Common & { category: DocumentCategory | null }) {
  const toast = useToast();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [deactivating, setDeactivating] = useState(false); // confirmed first; reactivating acts at once

  async function send(body: Record<string, unknown>, done: string) {
    setBusy(true);
    setError("");
    const result = category ? await api(`/funds/${fundId}/document-categories/${category.id}`, body) : await api(`/funds/${fundId}/document-categories`, body);
    setBusy(false);
    if (!result.ok) return setError(errorMessage(result.error));
    toast(done);
    onDone();
    onClose();
  }

  async function deactivate() {
    await send({ active: false }, "Catégorie désactivée");
    setDeactivating(false);
  }

  return (
    <Dialog
      open
      onClose={() => !busy && onClose()}
      title={category ? "Catégorie du fonds" : "Nouvelle catégorie"}
      actions={<Actions onClose={onClose} busy={busy} form="official-category" label={category ? "Renommer" : "Créer"} />}
    >
      <form
        id="official-category"
        onSubmit={(e) => {
          e.preventDefault();
          void send({ name: new FormData(e.currentTarget).get("name") }, category ? "Catégorie renommée" : "Catégorie créée");
        }}
        className="flex flex-col gap-4"
      >
        <Alert>{error}</Alert>
        <TextField label="Nom" name="name" maxLength={100} defaultValue={category?.name ?? ""} placeholder="Lettres aux porteurs" />
        <Note className="text-xs">Propre à ce fonds : elle s'ajoute aux catégories communes, gérées par les administrateurs.</Note>
        {category && (
          <Button
            variant="outlined"
            color={category.active ? "danger" : "primary"}
            className="self-start"
            disabled={busy}
            onClick={() => (category.active ? setDeactivating(true) : void send({ active: true }, "Catégorie réactivée"))}
          >
            {category.active ? "Désactiver (plus de dépôt)" : "Réactiver"}
          </Button>
        )}
      </form>
      {/* Inside the dialog: Headless UI stacks it over this one */}
      <ConfirmDialog
        open={deactivating}
        onClose={() => setDeactivating(false)}
        onConfirm={() => void deactivate()}
        busy={busy}
        title="Désactiver la catégorie"
        confirmLabel="Désactiver"
      >
        Plus aucun document ne pourra être déposé dans <strong>{category?.name}</strong> pour ce fonds. Les documents qu'elle contient y restent, et elle
        reste affichée tant qu'elle en contient. Vous pourrez la réactiver.
      </ConfirmDialog>
    </Dialog>
  );
}
