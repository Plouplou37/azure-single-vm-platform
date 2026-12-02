"use client";
// « Donner mon avis »: a short message to the team (an idea, something missing, a bug), sent with
// the page it was written on. The administrators read them (Administration › Avis des
// utilisateurs). The text is kept if the dialog is closed before sending.
import { usePathname } from "next/navigation";
import { useState, type FormEvent } from "react";
import { api } from "@/shared/api";
import { errorMessage } from "@/shared/lib";
import { Alert, Button, Dialog, TextArea, useToast } from "@/shared/ui";

const MAX = 5000; // as the API (routes/feedback.ts)

export function FeedbackDialog({ open, onClose }: { open: boolean; onClose: () => void }) {
  const path = usePathname();
  const toast = useToast();
  const [body, setBody] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  async function send(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy(true);
    const result = await api("/feedback", { body, page: path });
    setBusy(false);
    if (!result.ok) return setError(errorMessage(result.error));
    setBody("");
    setError("");
    onClose();
    toast("Merci : votre avis a bien été transmis à l'équipe.");
  }

  const close = () => {
    if (!busy) onClose();
  };

  return (
    <Dialog
      open={open}
      onClose={close}
      title="Donner mon avis"
      width="lg"
      actions={
        <>
          <Button variant="outlined" onClick={close} disabled={busy} fullWidth className="sm:w-auto">
            Annuler
          </Button>
          <Button type="submit" form="feedback-form" busy={busy} disabled={!body.trim()} fullWidth className="sm:w-auto">
            Envoyer
          </Button>
        </>
      }
    >
      <form id="feedback-form" onSubmit={send} className="flex flex-col gap-4">
        <p className="text-sm text-content-secondary">
          Une idée, un manque, quelque chose qui ne marche pas ? Dites-le-nous : chaque message est lu par l'équipe qui fait évoluer la plateforme.
        </p>
        <Alert>{error}</Alert>
        <TextArea
          label="Votre message"
          name="body"
          rows={6}
          maxLength={MAX}
          value={body}
          onChange={(e) => setBody(e.target.value)}
          help={`Envoyé avec la page où vous êtes : ${path}`}
          autoFocus
        />
      </form>
    </Dialog>
  );
}
