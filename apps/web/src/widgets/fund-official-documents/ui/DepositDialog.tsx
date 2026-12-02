"use client";
// Depositing official documents: each file is sent as soon as it is chosen or dropped (format and
// antivirus checked by the API on the way), then the depositor gives each one its title, its
// category, its share class if it concerns one only, and its date, and publishes them all at once.
// No guessing: the category is the card the files were dropped on, or the one chosen; none: Autres.
// Remount it (new `key`) for each deposit.
import { useEffect, useId, useRef, useState } from "react";
import { IoAttach, IoClose, IoDocumentAttachOutline } from "react-icons/io5";
import { ACCEPT, fileProblem, formatSize, FORMATS_TEXT, type Attachment } from "@/entities/document";
import { titleFromFileName, type DocumentCategory, type OfficialShareClass } from "@/entities/official-document";
import { api, uploadFile } from "@/shared/api";
import { errorMessage } from "@/shared/lib";
import { Alert, Button, Dialog, Note, SelectField, Spinner, TextField, useToast } from "@/shared/ui";

type Item = {
  key: string;
  name: string;
  size: number;
  progress: number;
  documentId?: number;
  error?: string;
  title: string;
  categoryId: string; // "" : Autres
  shareClassId: string; // "" : none
  asOf: string;
};

export function DepositDialog({
  fundId,
  files,
  categoryId,
  categories,
  shareClasses,
  today,
  onClose,
  onDone,
}: {
  fundId: number;
  files: File[]; // dropped on a card, or none (chosen in the dialog)
  categoryId: number | null; // the card's category, or none
  categories: DocumentCategory[]; // the active ones
  shareClasses: OfficialShareClass[]; // the open ones
  today: string;
  onClose: () => void;
  onDone: () => void;
}) {
  const toast = useToast();
  const inputId = useId();
  const input = useRef<HTMLInputElement>(null);
  const [items, setItems] = useState<Item[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const started = useRef(false);

  const update = (key: string, change: Partial<Item>) => setItems((list) => list.map((i) => (i.key === key ? { ...i, ...change } : i)));

  function add(chosen: File[]) {
    for (const [index, file] of chosen.entries()) {
      const key = `${Date.now()}-${index}-${file.name}`;
      const problem = fileProblem(file);
      setItems((list) => [
        ...list,
        {
          key,
          name: file.name,
          size: file.size,
          progress: 0,
          title: titleFromFileName(file.name),
          categoryId: categoryId ? String(categoryId) : "",
          shareClassId: "",
          asOf: today,
          ...(problem ? { error: problem } : {}),
        },
      ]);
      if (problem) continue;
      void uploadFile<Attachment>(`/documents?fund=${fundId}&name=${encodeURIComponent(file.name)}`, file, (progress) => update(key, { progress })).then(
        (result) => update(key, result.ok ? { documentId: result.data.id, progress: 1 } : { error: errorMessage(result.error) }),
      );
    }
    if (input.current) input.current.value = ""; // the same file can be chosen again
  }

  // The files dropped on a card start at once (once: the ref survives React's double run in dev)
  useEffect(() => {
    if (started.current) return;
    started.current = true;
    if (files.length) add(files);
  }, []); // only when the dialog opens

  const ready = items.filter((i) => i.documentId !== undefined && !i.error);
  const sending = items.some((i) => i.documentId === undefined && !i.error);

  async function publish() {
    setBusy(true);
    setError("");
    const result = await api(`/funds/${fundId}/official-documents`, {
      items: ready.map((i) => ({
        documentId: i.documentId,
        categoryId: i.categoryId ? Number(i.categoryId) : null,
        shareClassId: i.shareClassId ? Number(i.shareClassId) : null,
        title: i.title,
        asOf: i.asOf,
      })),
    });
    setBusy(false);
    if (!result.ok) return setError(errorMessage(result.error));
    toast(ready.length > 1 ? `${ready.length} documents publiés` : "Document publié");
    onDone();
    onClose();
  }

  const defaultName = categories.find((c) => c.isDefault)?.name ?? "Autres";

  return (
    <Dialog
      open
      onClose={() => !busy && onClose()}
      title="Déposer des documents officiels"
      width="xl"
      actions={
        <>
          <Button variant="outlined" onClick={onClose} disabled={busy} fullWidth className="sm:w-auto">
            Annuler
          </Button>
          <Button onClick={() => void publish()} busy={busy} disabled={sending || ready.length === 0} fullWidth className="sm:w-auto">
            {ready.length > 1 ? `Publier les ${ready.length} documents` : "Publier"}
          </Button>
        </>
      }
    >
      <div
        className="flex flex-col gap-4"
        onDragOver={(e) => {
          if (!e.dataTransfer.types.includes("Files")) return;
          e.preventDefault();
          e.stopPropagation();
        }}
        onDrop={(e) => {
          if (e.dataTransfer.files.length === 0) return;
          e.preventDefault();
          e.stopPropagation(); // added here: the list behind must not open another deposit
          add([...e.dataTransfer.files]);
        }}
      >
        <Alert>{error}</Alert>
        {items.length === 0 && <Note>Choisissez les fichiers à publier. Ils sont vérifiés (format, antivirus) dès leur envoi.</Note>}
        <ul className="flex flex-col gap-3" aria-label="Documents à publier">
          {items.map((item) => (
            <li key={item.key} className={`flex flex-col gap-3 rounded-lg border p-3 ${item.error ? "border-theme-error/50" : ""}`}>
              <div className="flex min-h-7 items-center gap-2 text-sm">
                {item.documentId === undefined && !item.error ? (
                  <Spinner className="h-4 w-4 shrink-0" />
                ) : (
                  <IoDocumentAttachOutline className="h-4 w-4 shrink-0 text-content-secondary" aria-hidden />
                )}
                <span className="min-w-0 flex-1 truncate">{item.name}</span>
                <span className="shrink-0 text-xs tabular-nums text-content-muted">{formatSize(item.size)}</span>
                <button
                  type="button"
                  onClick={() => setItems((list) => list.filter((i) => i.key !== item.key))}
                  aria-label={`Retirer ${item.name}`}
                  className="-mr-1 inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-md hover:bg-surface-hover"
                >
                  <IoClose className="h-4 w-4" aria-hidden />
                </button>
              </div>
              {item.error ? (
                <p className="text-xs text-theme-error">{item.error}</p>
              ) : (
                <>
                  {item.documentId === undefined && (
                    <div className="h-1 overflow-hidden rounded bg-surface-hover" aria-hidden>
                      <div className="h-full bg-bleu-atlantis transition-[width]" style={{ width: `${Math.round(item.progress * 100)}%` }} />
                    </div>
                  )}
                  <div className="grid gap-3 sm:grid-cols-2">
                    <TextField label="Titre" value={item.title} maxLength={200} onChange={(e) => update(item.key, { title: e.target.value })} />
                    <SelectField label="Catégorie" required={false} value={item.categoryId} onChange={(e) => update(item.key, { categoryId: e.target.value })}>
                      <option value="">{defaultName}</option>
                      {categories
                        .filter((c) => !c.isDefault)
                        .map((c) => (
                          <option key={c.id} value={c.id}>
                            {c.name}
                          </option>
                        ))}
                    </SelectField>
                    {shareClasses.length > 0 && (
                      <SelectField label="Part" required={false} value={item.shareClassId} onChange={(e) => update(item.key, { shareClassId: e.target.value })}>
                        <option value="">Toutes les parts</option>
                        {shareClasses.map((s) => (
                          <option key={s.id} value={s.id}>
                            {s.name} · {s.isin}
                          </option>
                        ))}
                      </SelectField>
                    )}
                    <TextField label="Date du document" type="date" value={item.asOf} onChange={(e) => update(item.key, { asOf: e.target.value })} />
                  </div>
                </>
              )}
            </li>
          ))}
        </ul>
        <label
          htmlFor={inputId}
          className="flex cursor-pointer flex-col items-center gap-1 rounded-md border border-dashed px-3 py-4 text-center text-sm text-content-secondary transition-colors hover:border-bleu-atlantis/60 hover:text-bleu-atlantis"
        >
          <IoAttach className="h-5 w-5" aria-hidden />
          <span>
            <span className="hidden md:inline">Glissez vos fichiers ici, ou </span>
            <span className="font-medium underline underline-offset-2">{items.length ? "ajoutez-en d'autres" : "choisissez-les"}</span>
          </span>
          <span className="text-xs text-content-muted">{FORMATS_TEXT}</span>
        </label>
        <input ref={input} id={inputId} type="file" multiple accept={ACCEPT} onChange={(e) => add([...(e.target.files ?? [])])} className="sr-only" />
        <Note className="text-xs">Sans catégorie choisie, un document va dans « {defaultName} ». Tous ceux qui suivent le fonds le verront dès sa publication.</Note>
      </div>
    </Dialog>
  );
}
