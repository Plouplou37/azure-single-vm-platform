"use client";
// What can be done with a publication, as the API allows it: change, publish or delete its draft
// (its author); withdraw it (its author or an administrator, with a reason); write a correction.
// Publishing asks for a confirmation that says how many people it reaches today.
import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";
import type { PublicationDetail } from "@/entities/publication";
import { api } from "@/shared/api";
import { errorMessage } from "@/shared/lib";
import { Alert, Button, ButtonLink, ConfirmDialog, Dialog, Note, TextArea, useToast } from "@/shared/ui";

type Pending = "publish" | "delete" | "withdraw" | null;

export function hasActions(p: PublicationDetail): boolean {
  const a = p.actions;
  return a.edit || a.publish || a.delete || a.withdraw || a.correct;
}

export function PublicationActions({ publication: p, onChange }: { publication: PublicationDetail; onChange: () => void }) {
  const router = useRouter();
  const toast = useToast();
  const [pending, setPending] = useState<Pending>(null);
  const [audience, setAudience] = useState<number | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const { actions } = p;

  async function openPublish() {
    setAudience(null);
    setPending("publish");
    const params = new URLSearchParams({ target: p.target });
    if (p.organisation) params.set("organisation", String(p.organisation.id));
    if (p.target === "funds") params.set("funds", p.funds.map((f) => f.id).join(","));
    const result = await api<{ count: number }>(`/publications/audience?${params}`);
    if (result.ok) setAudience(result.data.count);
  }

  async function publish() {
    setBusy(true);
    const result = await api<{ recipients: number }>(`/publications/${p.id}/publish`, {});
    setBusy(false);
    setPending(null);
    if (!result.ok) return toast(errorMessage(result.error), "error");
    toast(`Publiée pour ${result.data.recipients} destinataire${result.data.recipients > 1 ? "s" : ""}`);
    onChange();
  }

  async function remove() {
    setBusy(true);
    const result = await api(`/publications/${p.id}/delete`, {});
    setBusy(false);
    setPending(null);
    if (!result.ok) return toast(errorMessage(result.error), "error");
    toast("Brouillon supprimé");
    router.push("/publications/gestion");
  }

  async function withdraw(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy(true);
    setError("");
    const result = await api(`/publications/${p.id}/withdraw`, { reason: new FormData(event.currentTarget).get("reason") });
    setBusy(false);
    if (!result.ok) return setError(errorMessage(result.error));
    setPending(null);
    toast("Publication retirée");
    onChange();
  }

  if (!hasActions(p)) return null;

  return (
    <div className="flex flex-col gap-2">
      {actions.publish && (
        <Button onClick={() => void openPublish()} fullWidth>
          Publier…
        </Button>
      )}
      {actions.edit && (
        <ButtonLink href={`/publications/${p.id}/modifier`} variant="outlined" fullWidth>
          Modifier
        </ButtonLink>
      )}
      {actions.correct && (
        <ButtonLink href={`/publications/nouvelle?rectifie=${p.id}`} variant="outlined" fullWidth>
          Rédiger un rectificatif
        </ButtonLink>
      )}
      {actions.withdraw && (
        <Button
          variant="outlined"
          color="danger"
          onClick={() => {
            setError("");
            setPending("withdraw");
          }}
          fullWidth
        >
          Retirer…
        </Button>
      )}
      {actions.delete && (
        <Button variant="ghost" color="danger" onClick={() => setPending("delete")} fullWidth>
          Supprimer le brouillon
        </Button>
      )}

      <ConfirmDialog
        open={pending === "publish"}
        onClose={() => setPending(null)}
        onConfirm={() => void publish()}
        busy={busy}
        danger={false}
        title="Publier"
        confirmLabel="Publier"
      >
        <p>
          {audience === null
            ? "Calcul des destinataires…"
            : `Elle sera visible par ${audience} destinataire${audience > 1 ? "s" : ""} aujourd'hui${p.sendEmail ? ", qui la recevront aussi par e-mail (sauf les désinscrits)" : ""}.`}
        </p>
        <p className="mt-2">Une fois publiée, elle ne peut plus être modifiée : seulement rectifiée par une nouvelle publication, ou retirée.</p>
      </ConfirmDialog>

      <ConfirmDialog
        open={pending === "delete"}
        onClose={() => setPending(null)}
        onConfirm={() => void remove()}
        busy={busy}
        title="Supprimer le brouillon"
        confirmLabel="Supprimer"
      >
        Le brouillon « {p.title} » et ses documents sont supprimés. Il n'a jamais été publié.
      </ConfirmDialog>

      <Dialog
        open={pending === "withdraw"}
        onClose={() => !busy && setPending(null)}
        title="Retirer la publication"
        width="lg"
        actions={
          <>
            <Button variant="outlined" onClick={() => setPending(null)} disabled={busy} fullWidth className="sm:w-auto">
              Annuler
            </Button>
            <Button type="submit" form="withdraw-publication" color="danger" busy={busy} fullWidth className="sm:w-auto">
              Retirer
            </Button>
          </>
        }
      >
        <form id="withdraw-publication" onSubmit={withdraw} className="flex flex-col gap-4">
          <Note>
            Elle disparaît pour ses destinataires, avec ses documents, et les e-mails pas encore partis ne partent pas. Elle reste visible par
            son auteur et les administrateurs, et dans le journal d'audit. Pour corriger une erreur sans la retirer, rédigez plutôt un
            rectificatif.
          </Note>
          <Alert>{error}</Alert>
          <TextArea label="Motif" name="reason" rows={3} maxLength={2000} help="Ex. : chiffres erronés, mauvais destinataires…" />
        </form>
      </Dialog>
    </div>
  );
}
