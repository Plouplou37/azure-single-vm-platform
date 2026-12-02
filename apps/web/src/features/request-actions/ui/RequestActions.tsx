"use client";
// What can be done on a conseil, as a row of buttons in its header: the manager side takes it, moves it to "en
// analyse" or "attente conseiller", closes it with an outcome and a conclusion (« Bilan / conclusion »):
// the closure then waits for the adviser side, who validates it or contests it with a reason; an
// administrator reopens a closed one, with a reason. Only what the API allows is shown.
import { useState, type FormEvent } from "react";
import { CONCLUSION_LABEL, OUTCOME_LABEL, STATUS, type Outcome, type RequestDetail, type RequestStatus } from "@/entities/request";
import { api } from "@/shared/api";
import { errorMessage } from "@/shared/lib";
import { Alert, Button, Dialog, Note, SelectField, TextArea, useToast } from "@/shared/ui";

export const hasRequestActions = (a: RequestDetail["actions"]) =>
  a.take || a.setStatus.length > 0 || a.close.length > 0 || a.validateClose || a.contestClose || a.reopen;

type Decision = "close" | "validate" | "contest" | "reopen";

const TITLE: Record<Decision, string> = {
  close: "Clôturer le conseil",
  validate: "Valider la clôture",
  contest: "Contester la clôture",
  reopen: "Rouvrir le conseil",
};
const CONFIRM: Record<Decision, string> = { close: "Proposer la clôture", validate: "Valider", contest: "Contester", reopen: "Rouvrir" };
const DONE: Record<Decision, string> = {
  close: "Clôture proposée au conseiller",
  validate: "Clôture validée : le conseil est clôturé",
  contest: "Clôture contestée : le conseil repasse en analyse",
  reopen: "Conseil rouvert",
};

export function RequestActions({ request, onChange }: { request: RequestDetail; onChange: () => void }) {
  const toast = useToast();
  const [dialog, setDialog] = useState<Decision | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState<string | null>(null);
  const { actions } = request;

  async function run(key: string, path: string, body: unknown, done: string) {
    setBusy(key);
    const result = await api(`/requests/${request.id}${path}`, body);
    setBusy(null);
    if (!result.ok) return toast(errorMessage(result.error), "error");
    toast(done);
    onChange();
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!dialog) return;
    const form = new FormData(event.currentTarget);
    setBusy(dialog);
    setError("");
    const reason = form.get("reason");
    const result =
      dialog === "close"
        ? await api(`/requests/${request.id}/close`, { outcome: form.get("outcome"), reason })
        : dialog === "validate"
          ? await api(`/requests/${request.id}/close/validate`, {})
          : dialog === "contest"
            ? await api(`/requests/${request.id}/close/contest`, { reason })
            : await api(`/requests/${request.id}/reopen`, { reason });
    setBusy(null);
    if (!result.ok) return setError(errorMessage(result.error));
    toast(DONE[dialog]);
    setDialog(null);
    onChange();
  }

  if (!hasRequestActions(actions)) return null;
  const open = (which: Decision) => {
    setError("");
    setDialog(which);
  };
  const proposed = request.outcome ? OUTCOME_LABEL[request.outcome] : null;

  return (
    <>
      {actions.take && (
        <Button size="sm" busy={busy === "take"} onClick={() => void run("take", "/take", {}, "Conseil pris en charge")}>
          {request.assignee ? "Reprendre le conseil" : "Prendre en charge"}
        </Button>
      )}
      {actions.setStatus.map((status: RequestStatus) => (
        <Button
          key={status}
          variant="outlined"
          size="sm"
          busy={busy === status}
          onClick={() => void run(status, "/status", { status }, `Conseil passé en « ${STATUS[status].label} »`)}
        >
          {status === "waiting_adviser" ? "Attendre le conseiller" : "Passer en analyse"}
        </Button>
      ))}
      {actions.close.length > 0 && (
        <Button variant="outlined" color="success" size="sm" onClick={() => open("close")}>
          Clôturer…
        </Button>
      )}
      {actions.validateClose && (
        <Button color="success" size="sm" onClick={() => open("validate")}>
          Valider la clôture…
        </Button>
      )}
      {actions.contestClose && (
        <Button variant="outlined" size="sm" onClick={() => open("contest")}>
          Contester…
        </Button>
      )}
      {actions.reopen && (
        <Button variant="outlined" size="sm" onClick={() => open("reopen")}>
          Rouvrir…
        </Button>
      )}

      <Dialog
        open={dialog !== null}
        onClose={() => busy === null && setDialog(null)}
        title={dialog ? TITLE[dialog] : ""}
        width="lg"
        actions={
          <>
            <Button variant="outlined" onClick={() => setDialog(null)} disabled={busy !== null} fullWidth className="sm:w-auto">
              Annuler
            </Button>
            <Button type="submit" form="request-decision" busy={busy !== null} fullWidth className="sm:w-auto">
              {dialog ? CONFIRM[dialog] : ""}
            </Button>
          </>
        }
      >
        <form id="request-decision" onSubmit={submit} className="flex flex-col gap-4">
          {dialog === "close" && (
            <>
              <Note>
                L'issue et le bilan documentent votre décision de gestion. Ils sont visibles du conseiller et conservés dans le journal d'audit. Le
                conseil n'est clôturé qu'une fois la clôture validée par le conseiller : d'ici là, il est « Clôture à valider ». « Aménagé » porte sur la
                dernière version du conseil : modifiez-le d'abord si ce qui est exécuté diffère.
              </Note>
              <Alert>{error}</Alert>
              <SelectField label="Issue" name="outcome" defaultValue={actions.close.length === 1 ? actions.close[0] : ""}>
                <option value="" disabled>
                  Choisir…
                </option>
                {actions.close.map((value: Outcome) => (
                  <option key={value} value={value}>
                    {OUTCOME_LABEL[value]}
                  </option>
                ))}
              </SelectField>
              <TextArea
                label={CONCLUSION_LABEL}
                name="reason"
                rows={4}
                maxLength={5000}
                help="Ex. : ordre passé le 12/11 pour 3 % au lieu de 5 % ; hors des contraintes du fonds…"
              />
            </>
          )}
          {dialog === "validate" && (
            <>
              <Note>
                Le gérant propose de clôturer ce conseil{proposed ? ` avec l'issue « ${proposed} »` : ""}. En validant, vous confirmez la clôture : le conseil
                est clôturé et la discussion se ferme. Pour la reprendre, contestez plutôt la clôture.
              </Note>
              {request.outcomeReason && (
                <div className="flex flex-col gap-1">
                  <span className="text-xs font-medium text-content-secondary">{CONCLUSION_LABEL}</span>
                  <p className="whitespace-pre-wrap break-words rounded-md border bg-surface-bg p-3 text-sm">{request.outcomeReason}</p>
                </div>
              )}
              <Alert>{error}</Alert>
            </>
          )}
          {dialog === "contest" && (
            <>
              <Note>Le conseil repasse en analyse chez le gérant, sans issue. La clôture proposée reste dans l'historique et le journal d'audit.</Note>
              <Alert>{error}</Alert>
              <TextArea label="Motif de la contestation" name="reason" rows={3} maxLength={5000} help="Ex. : l'ordre n'a pas encore été passé." />
            </>
          )}
          {dialog === "reopen" && (
            <>
              <Note>Le conseil repasse en analyse. L'issue précédente reste dans l'historique et le journal d'audit.</Note>
              <Alert>{error}</Alert>
              <TextArea label="Motif de la réouverture" name="reason" rows={3} maxLength={5000} help="Ex. : clôturé par erreur." />
            </>
          )}
        </form>
      </Dialog>
    </>
  );
}
