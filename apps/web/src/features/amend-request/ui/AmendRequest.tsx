"use client";
// Changing a sent conseil, from either side, until it is closed: its lines again and why they
// change. Each change is a new version, shown in the conversation
// with what moved, and the other side is told. Nobody has to accept it: the discussion goes on.
import { useState, type FormEvent } from "react";
import { IoCreateOutline } from "react-icons/io5";
import { AdviceEditor, isLegacyAdvice, type Advice, type AdviceLine, type RequestDetail } from "@/entities/request";
import { api } from "@/shared/api";
import { errorMessage } from "@/shared/lib";
import { Alert, Button, Dialog, Note, TextArea, useToast } from "@/shared/ui";

const line = (instrument: string, side: AdviceLine["side"]): AdviceLine => ({ instrument, side, amount: "" });

// The lines to start from: those of the version in force. A request sent before the instrument
// lines (one ISIN, a direction) becomes lines to complete.
function startFrom(form: RequestDetail["form"]): Advice {
  if (!form) return { lines: [] };
  if (!isLegacyAdvice(form)) return { lines: form.lines.map((l) => ({ ...l })) };
  const lines = form.direction === "switch" ? [line(form.isin, "sell"), line(form.targetIsin ?? "", "buy")] : [line(form.isin, form.direction)];
  return { lines };
}

export function AmendRequest({ request, onChange }: { request: RequestDetail; onChange: () => void }) {
  const toast = useToast();
  const [open, setOpen] = useState(false);
  const [form, setForm] = useState<Advice>(() => startFrom(request.form));
  const [reason, setReason] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  if (!request.actions.amend) return null;

  function show() {
    setForm(startFrom(request.form)); // the latest version, even if it changed since
    setReason("");
    setError("");
    setOpen(true);
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy(true);
    setError("");
    const result = await api(`/requests/${request.id}/amend`, { form, reason });
    setBusy(false);
    if (!result.ok) return setError(errorMessage(result.error));
    toast("Conseil modifié");
    setOpen(false);
    onChange();
  }

  return (
    <>
      <Button variant="outlined" size="sm" icon={<IoCreateOutline className="h-4 w-4" />} onClick={show}>
        Modifier
      </Button>
      <Dialog
        open={open}
        onClose={() => !busy && setOpen(false)}
        title="Modifier le conseil"
        width="xl"
        actions={
          <>
            <Button variant="outlined" onClick={() => setOpen(false)} disabled={busy} fullWidth className="sm:w-auto">
              Annuler
            </Button>
            <Button type="submit" form="request-amend" busy={busy} fullWidth className="sm:w-auto">
              Enregistrer la modification
            </Button>
          </>
        }
      >
        <form id="request-amend" onSubmit={submit} className="flex flex-col gap-4">
          <Note>
            La modification devient la version en vigueur. Elle apparaît dans la discussion avec ce qui a changé et son motif, et l'autre partie
            est prévenue. Les versions précédentes restent consultables.
          </Note>
          <Alert>{error}</Alert>
          <AdviceEditor value={form} onChange={setForm} />
          <TextArea
            label="Motif de la modification"
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            rows={2}
            maxLength={5000}
            help="Ex. : 3 % au lieu de 5 %, l'exposition actions du fonds est déjà élevée."
          />
        </form>
      </Dialog>
    </>
  );
}
