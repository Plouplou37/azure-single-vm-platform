"use client";
// The answer bar under a conseil's conversation, kept at the bottom: the text, attachments, an
// internal note for the manager side, the send button. Ctrl+Enter (Cmd+Enter on a Mac) sends.
import { useRef, useState, type FormEvent, type KeyboardEvent } from "react";
import { IoSend } from "react-icons/io5";
import { AttachmentPicker } from "@/entities/document";
import { api } from "@/shared/api";
import { errorMessage } from "@/shared/lib";
import { Alert, Button, FIELD_CLASS } from "@/shared/ui";

export function ReplyForm({ requestId, fundId, canNote = false, onSent }: { requestId: number; fundId: number; canNote?: boolean; onSent: () => void }) {
  const formRef = useRef<HTMLFormElement>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [documents, setDocuments] = useState<number[]>([]);
  const [uploading, setUploading] = useState(false);
  const [round, setRound] = useState(0); // a new picker, empty, after each message sent
  const [internal, setInternal] = useState(false); // an internal note, for the manager side only

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const formElement = event.currentTarget;
    setBusy(true);
    setError("");
    const text = new FormData(formElement).get("body");
    const result = internal
      ? await api(`/requests/${requestId}/notes`, { body: text })
      : await api(`/requests/${requestId}/messages`, { body: text, documents });
    setBusy(false);
    if (!result.ok) return setError(errorMessage(result.error));
    formElement.reset();
    setRound((r) => r + 1);
    onSent();
  }

  const shortcut = (event: KeyboardEvent<HTMLTextAreaElement>) => {
    if (event.key === "Enter" && (event.ctrlKey || event.metaKey)) formRef.current?.requestSubmit();
  };

  return (
    <form
      ref={formRef}
      onSubmit={submit}
      className={`flex flex-col gap-2 rounded-xl border p-2.5 shadow-sm backdrop-blur-sm ${internal ? "border-dashed border-theme-warning/70 bg-theme-warning/5" : "bg-surface/90"}`}
    >
      <Alert>{error}</Alert>
      <label htmlFor={`reply-${requestId}`} className="sr-only">
        {internal ? "Note interne" : "Votre réponse"}
      </label>
      <textarea
        id={`reply-${requestId}`}
        name="body"
        required
        rows={2}
        maxLength={10000}
        onKeyDown={shortcut}
        placeholder={internal ? "Note interne, pour les gérants…" : "Votre réponse…"}
        className={`${FIELD_CLASS} max-h-48 resize-y`}
      />
      <div className="flex flex-wrap items-end gap-x-3 gap-y-2">
        <div className="min-w-0 flex-1">
          {internal ? (
            <p className="text-xs text-content-muted">Visible des gérants seulement, sans pièce jointe.</p>
          ) : (
            <AttachmentPicker key={round} scope={`fund=${fundId}`} onChange={setDocuments} onBusyChange={setUploading} compact />
          )}
        </div>
        {canNote && (
          <label className="flex min-h-9 cursor-pointer items-center gap-2 text-sm">
            <input type="checkbox" checked={internal} onChange={(e) => setInternal(e.target.checked)} className="h-4 w-4 accent-bleu-atlantis" />
            Note interne
          </label>
        )}
        <Button type="submit" busy={busy} disabled={uploading && !internal} icon={<IoSend className="h-4 w-4" />} title="Ctrl + Entrée">
          {internal ? "Ajouter" : "Envoyer"}
        </Button>
      </div>
    </form>
  );
}
