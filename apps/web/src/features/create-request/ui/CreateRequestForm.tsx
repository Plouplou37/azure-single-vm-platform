"use client";
// Writing a conseil, by an adviser: new, or a draft taken up again. It is about one or more funds
// of a range they follow (the whole range at once if they like). A conseil, whatever it is about
// (a question too): a subject, required to send it, a message and lines if they help (free text,
// all optional). Saved as a draft at any time (seen by its author only), sent when complete;
// attachments go with the sending. The API checks everything again (adviser side, active funds,
// one range). A desired date is no longer asked: a draft that had one keeps it.
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useState, type FormEvent } from "react";
import { IoSaveOutline, IoSend, IoTrashOutline } from "react-icons/io5";
import { AttachmentPicker } from "@/entities/document";
import { fundsByRange, type MyFund } from "@/entities/fund";
import { AdviceEditor, isLegacyAdvice, URGENCY_LABEL, type Advice, type RequestDetail, type Urgency } from "@/entities/request";
import { api } from "@/shared/api";
import { errorMessage } from "@/shared/lib";
import { Alert, Button, ButtonLink, ConfirmDialog, EmptyState, Loading, SelectField, TextArea, TextField, useToast } from "@/shared/ui";
import { FundPicker } from "./FundPicker";

// The lines worth sending: the empty rows of the form left out
const filled = (form: Advice): Advice => ({ lines: form.lines.filter((l) => l.instrument.trim() || l.amount.trim()) });

export function CreateRequestForm({ fundId, draft, onChange }: { fundId?: number; draft?: RequestDetail; onChange?: () => void }) {
  const router = useRouter();
  const toast = useToast();
  const advice = draft?.form && !isLegacyAdvice(draft.form) ? draft.form : null;
  const [funds, setFunds] = useState<MyFund[] | null>(null);
  const [rangeId, setRangeId] = useState<number | null>(draft?.range?.id ?? null);
  const [fundIds, setFundIds] = useState<number[]>(draft?.funds.map((f) => f.id) ?? []);
  const [subject, setSubject] = useState(draft?.subject ?? "");
  const [form, setForm] = useState<Advice>({ lines: advice?.lines ?? [] });
  const [urgency, setUrgency] = useState<Urgency>(draft?.urgency ?? "normal");
  const [message, setMessage] = useState(draft?.draftMessage ?? "");
  const [documents, setDocuments] = useState<number[]>([]);
  const [uploading, setUploading] = useState(false);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState<"draft" | "send" | "delete" | null>(null);
  const [deleting, setDeleting] = useState(false);

  // The active funds of the ranges where the user is on the adviser side, and may write
  useEffect(() => {
    void api<MyFund[]>("/funds").then((r) => {
      const mine = r.ok ? r.data.filter((f) => f.side === "adviser" && f.level === "contributor" && f.active && f.range) : [];
      setFunds(mine);
      if (draft) return;
      // A fund chosen in advance (from its page): its range, that fund; one range only: that one
      const chosen = mine.find((f) => f.id === fundId);
      const groups = fundsByRange(mine);
      const range = chosen?.range ?? (groups.length === 1 ? groups[0]!.range : null);
      const group = groups.find((g) => g.range.id === range?.id);
      setRangeId(range?.id ?? null);
      setFundIds(chosen ? [chosen.id] : group && group.funds.length === 1 ? [group.funds[0]!.id] : []);
    });
  }, [fundId, draft]);

  const groups = useMemo(() => fundsByRange(funds ?? []), [funds]);

  const content = () => ({
    fundIds,
    subject,
    message,
    urgency,
    desiredOn: draft?.desiredOn ?? null,
    form: filled(form),
  });

  const failed = (code: string) => {
    setBusy(null);
    setError(errorMessage(code));
    window.scrollTo({ top: 0, behavior: "smooth" });
  };

  async function save() {
    setBusy("draft");
    setError("");
    if (draft) {
      const result = await api(`/requests/${draft.id}/draft`, content());
      if (!result.ok) return failed(result.error);
      setBusy(null);
      toast("Brouillon enregistré");
      return onChange?.();
    }
    const result = await api<{ id: number }>("/requests", { ...content(), draft: true });
    if (!result.ok) return failed(result.error);
    toast("Brouillon enregistré");
    router.push(`/conseils/${result.data.id}`);
  }

  async function send(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy("send");
    setError("");
    if (draft) {
      const saved = await api(`/requests/${draft.id}/draft`, content()); // the last changes first
      if (!saved.ok) return failed(saved.error);
      const sent = await api(`/requests/${draft.id}/submit`, { documents });
      if (!sent.ok) return failed(sent.error);
      toast("Conseil envoyé");
      return onChange?.();
    }
    const result = await api<{ id: number }>("/requests", { ...content(), documents });
    if (!result.ok) return failed(result.error);
    router.push(`/conseils/${result.data.id}`);
  }

  async function remove() {
    if (!draft) return;
    setBusy("delete");
    const result = await api(`/requests/${draft.id}/delete`, {});
    setBusy(null);
    setDeleting(false);
    if (!result.ok) return setError(errorMessage(result.error));
    toast("Brouillon supprimé");
    router.push("/conseils");
  }

  if (!funds) return <Loading />;
  if (!draft && groups.length === 0) {
    return (
      <EmptyState>
        Vous n'êtes conseiller sur aucun fonds : vous ne pouvez pas envoyer de conseil. Demandez à un administrateur de vous ajouter côté
        conseiller.
      </EmptyState>
    );
  }

  return (
    <form onSubmit={send} className="flex flex-col gap-5">
      <Alert>{error}</Alert>

      <FundPicker
        groups={groups}
        rangeId={rangeId}
        fundIds={fundIds}
        onChange={(range, ids) => {
          setRangeId(range);
          setFundIds(ids);
        }}
      />

      <TextField
        label="Objet"
        value={subject}
        onChange={(e) => setSubject(e.target.value)}
        maxLength={200}
        placeholder="Ex. : renforcer la tech"
      />

      <TextArea label="Message (facultatif)" value={message} onChange={(e) => setMessage(e.target.value)} rows={6} maxLength={10000} required={false} />

      <AdviceEditor value={form} onChange={setForm} />

      <div className="grid gap-4 sm:grid-cols-2">
        <SelectField label="Urgence" value={urgency} onChange={(e) => setUrgency(e.target.value as Urgency)}>
          {(Object.entries(URGENCY_LABEL) as [Urgency, string][]).map(([value, label]) => (
            <option key={value} value={value}>
              {label}
            </option>
          ))}
        </SelectField>
      </div>

      <AttachmentPicker scope={fundIds.length === 0 ? null : `fund=${fundIds[0]}`} onChange={setDocuments} onBusyChange={setUploading} />

      <div className="flex flex-col-reverse gap-2 sm:flex-row sm:items-center">
        {draft ? (
          <Button type="button" variant="outlined" color="danger" icon={<IoTrashOutline className="h-4 w-4" />} onClick={() => setDeleting(true)} className="sm:mr-auto">
            Supprimer le brouillon
          </Button>
        ) : (
          <ButtonLink href="/conseils" variant="outlined" className="sm:mr-auto sm:w-auto">
            Annuler
          </ButtonLink>
        )}
        <Button
          type="button"
          variant="outlined"
          busy={busy === "draft"}
          disabled={busy !== null || fundIds.length === 0}
          icon={<IoSaveOutline className="h-4 w-4" />}
          onClick={() => void save()}
        >
          Enregistrer le brouillon
        </Button>
        <Button type="submit" busy={busy === "send"} disabled={uploading || busy !== null || fundIds.length === 0} icon={<IoSend className="h-4 w-4" />}>
          Envoyer
        </Button>
      </div>

      <ConfirmDialog open={deleting} onClose={() => setDeleting(false)} onConfirm={() => void remove()} busy={busy === "delete"} title="Supprimer le brouillon" confirmLabel="Supprimer">
        Ce brouillon n'a jamais été envoyé : il disparaît définitivement.
      </ConfirmDialog>
    </form>
  );
}
