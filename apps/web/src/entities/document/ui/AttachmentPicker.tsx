"use client";
// Choosing the documents of a message or a publication: each file is sent as soon as it is chosen
// (checked by the antivirus on the way), with its progress; the message then only carries their ids.
// Remount it (new `key`) to start again empty after sending.
// With `photos` (a publication): a photo is brought down to a reasonable weight before it is sent
// (shrinkPhoto) and shows as a thumbnail; the other files show as a line, as in a message.
import { useEffect, useId, useRef, useState } from "react";
import { IoAttach, IoClose, IoDocumentAttachOutline, IoImagesOutline } from "react-icons/io5";
import { uploadFile } from "@/shared/api";
import { errorMessage } from "@/shared/lib";
import { Spinner } from "@/shared/ui";
import { shrinkPhoto } from "../model/shrink";
import { ACCEPT, type Attachment, fileProblem, FORMATS_TEXT, formatSize, isPhoto, isPhotoFile, MAX_ATTACHMENTS } from "../model/types";
import { Photo } from "./Photo";

// local: the chosen photo drawn from the computer (an object URL); kept: an attachment already sent
type Item = { key: string; name: string; size: number; progress: number; id?: number; error?: string; local?: string; kept?: Attachment };

function Thumbnail({ item }: { item: Item }) {
  const box = "h-14 w-14 shrink-0 overflow-hidden rounded-md border";
  if (item.local) return <img src={item.local} alt="" className={`${box} object-cover`} />;
  if (item.kept) return <Photo photo={item.kept} className={box} />;
  return null;
}

export function AttachmentPicker({
  scope,
  initial = [],
  onChange,
  onBusyChange,
  compact = false,
  photos = false,
}: {
  // Where the files go: "fund=12" (a fund's documents), "for=publication". null: no fund chosen yet
  scope: string | null;
  initial?: Attachment[]; // already attached (a draft being changed)
  onChange: (ids: number[]) => void;
  onBusyChange?: (busy: boolean) => void;
  compact?: boolean; // in a narrow answer bar: an icon button, the accepted formats in its tooltip
  photos?: boolean; // a publication: photos shrunk before sending, shown as thumbnails
}) {
  const inputId = useId();
  const input = useRef<HTMLInputElement>(null);
  const [items, setItems] = useState<Item[]>(() =>
    initial.map((d) => ({ key: `kept-${d.id}`, name: d.name, size: d.size, progress: 1, id: d.id, ...(photos && isPhoto(d) ? { kept: d } : {}) })),
  );

  const update = (key: string, change: Partial<Item>) => setItems((list) => list.map((i) => (i.key === key ? { ...i, ...change } : i)));

  // The parent learns which documents are ready, and whether a sending is still going on
  useEffect(() => {
    onChange(items.filter((i) => i.id !== undefined).map((i) => i.id!));
    onBusyChange?.(items.some((i) => i.id === undefined && !i.error));
  }, [items, onChange, onBusyChange]);

  // The photos drawn from the computer are freed when they leave the list, or the form
  const shown = useRef<Item[]>([]);
  shown.current = items;
  useEffect(() => () => shown.current.forEach((i) => i.local && URL.revokeObjectURL(i.local)), []);
  function remove(item: Item) {
    if (item.local) URL.revokeObjectURL(item.local);
    setItems((list) => list.filter((i) => i.key !== item.key));
  }

  // Another fund: the files already sent belong to the previous one
  const previousScope = useRef(scope);
  useEffect(() => {
    if (previousScope.current === scope) return;
    previousScope.current = scope;
    setItems([]);
  }, [scope]);

  async function send(key: string, chosen: File) {
    const file = photos && isPhotoFile(chosen.name) ? await shrinkPhoto(chosen) : chosen;
    if (file !== chosen) update(key, { name: file.name, size: file.size });
    const result = await uploadFile<Attachment>(`/documents?${scope}&name=${encodeURIComponent(file.name)}`, file, (progress) => update(key, { progress }));
    update(key, result.ok ? { id: result.data.id, progress: 1 } : { error: errorMessage(result.error) });
  }

  function choose(files: FileList | null) {
    if (!files || scope === null) return;
    const room = MAX_ATTACHMENTS - items.filter((i) => !i.error).length;
    for (const [index, file] of [...files].entries()) {
      const key = `${Date.now()}-${index}-${file.name}`;
      const problem = index >= room ? `${MAX_ATTACHMENTS} fichiers au plus.` : fileProblem(file);
      const local = photos && !problem && isPhotoFile(file.name) ? URL.createObjectURL(file) : undefined;
      setItems((list) => [...list, { key, name: file.name, size: file.size, progress: 0, ...(problem ? { error: problem } : {}), ...(local ? { local } : {}) }]);
      if (!problem) void send(key, file);
    }
    if (input.current) input.current.value = ""; // the same file can be chosen again
  }

  const label = photos ? "Ajouter des photos ou des documents" : "Joindre des fichiers";
  return (
    <div className="flex flex-col gap-2">
      {items.length > 0 && (
        <ul className="flex flex-col gap-1.5" aria-label="Fichiers à envoyer">
          {items.map((item) => (
            <li key={item.key} className={`flex flex-col gap-1 rounded-md border px-2.5 py-1.5 text-sm ${item.error ? "border-theme-error/50" : ""}`}>
              <div className="flex min-h-7 items-center gap-2">
                {item.local || item.kept ? (
                  <Thumbnail item={item} />
                ) : item.id === undefined && !item.error ? (
                  <Spinner className="h-4 w-4 shrink-0" />
                ) : (
                  <IoDocumentAttachOutline className="h-4 w-4 shrink-0 text-content-secondary" aria-hidden />
                )}
                <span className="min-w-0 flex-1 truncate">{item.name}</span>
                {(item.local || item.kept) && item.id === undefined && !item.error && <Spinner className="h-4 w-4 shrink-0" />}
                <span className="shrink-0 text-xs tabular-nums text-content-muted">{formatSize(item.size)}</span>
                <button
                  type="button"
                  onClick={() => remove(item)}
                  aria-label={`Retirer ${item.name}`}
                  className="-mr-1 inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-md hover:bg-surface-hover"
                >
                  <IoClose className="h-4 w-4" aria-hidden />
                </button>
              </div>
              {item.error ? (
                <p className="text-xs text-theme-error">{item.error}</p>
              ) : (
                item.id === undefined && (
                  <div className="h-1 overflow-hidden rounded bg-surface-hover" aria-hidden>
                    <div className="h-full bg-bleu-atlantis transition-[width]" style={{ width: `${Math.round(item.progress * 100)}%` }} />
                  </div>
                )
              )}
            </li>
          ))}
        </ul>
      )}
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
        <label
          htmlFor={inputId}
          title={compact ? `${label} : ${FORMATS_TEXT}` : undefined}
          className={`inline-flex min-h-9 items-center gap-1.5 rounded-md border text-sm font-medium transition-colors ${compact ? "min-w-9 justify-center px-2" : "px-3"} ${
            scope === null ? "cursor-not-allowed opacity-50" : "cursor-pointer hover:border-bleu-atlantis/60 hover:text-bleu-atlantis"
          }`}
        >
          {photos ? <IoImagesOutline className="h-4 w-4" aria-hidden /> : <IoAttach className="h-4 w-4" aria-hidden />}
          {compact ? <span className="sr-only">{label}</span> : label}
        </label>
        <input
          ref={input}
          id={inputId}
          type="file"
          multiple
          accept={ACCEPT}
          disabled={scope === null}
          onChange={(e) => choose(e.target.files)}
          className="sr-only"
        />
        {!compact && (
          <span className="text-xs text-content-muted">
            {scope === null ? "Choisissez d'abord le fonds." : photos ? `Photos JPG ou PNG, documents PDF, Word, Excel, PowerPoint ou CSV ; ${MAX_ATTACHMENTS} au plus` : FORMATS_TEXT}
          </span>
        )}
      </div>
    </div>
  );
}
