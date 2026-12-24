// Where a conseil stands, for the « Avancement » card: whose turn it is (which side has the ball,
// and whether it is the reader's), and its steps from sent to closed.
//   new             → the managers: someone has to take it
//   in_progress     → the managers: the one who took it analyses and answers
//   waiting_adviser → the advisers: the managers wait for the author's answer
//   closing         → the advisers: the managers closed it, an adviser validates or contests it
//   closed          → nobody: it is over, with its outcome
import { OUTCOME_LABEL, personName, type RequestDetail, type Side } from "./types.ts";

type Facts = Pick<RequestDetail, "status" | "outcome" | "assignee" | "author" | "mySide" | "submittedAt" | "createdAt" | "closedAt" | "history">;

// side: who has the ball (null once closed); mine: it is the reader's side
export type Turn = { side: Side | null; mine: boolean; title: string; detail: string };

export function turnOf(r: Facts, meId: number): Turn {
  const name = (p: { id: number; name: string; email: string } | null) => (p && p.id === meId ? "vous" : personName(p));
  if (r.status === "closed")
    return { side: null, mine: false, title: "Conseil clôturé", detail: r.outcome ? `Issue : ${OUTCOME_LABEL[r.outcome]}` : "La discussion est fermée" };
  if (r.status === "closing") {
    const mine = r.mySide === "adviser";
    const issue = r.outcome ? `Issue proposée : ${OUTCOME_LABEL[r.outcome]}` : "Clôture proposée par le gérant";
    return { side: "adviser", mine, title: mine ? "Clôture à valider" : "Clôture proposée au conseiller", detail: mine ? `${issue} : validez-la ou contestez-la` : issue };
  }
  if (r.status === "waiting_adviser") {
    const mine = r.mySide === "adviser";
    return {
      side: "adviser",
      mine,
      title: mine ? "À vous de répondre" : "Au tour du conseiller",
      detail: r.author.id === meId ? "Le gérant attend votre retour" : `Le gérant attend le retour de ${personName(r.author)}`,
    };
  }
  const mine = r.mySide === "manager";
  if (r.status === "new" || !r.assignee)
    return { side: "manager", mine, title: mine ? "À vous de jouer" : "Au tour du gérant", detail: mine ? "Prenez en charge ce conseil" : "En attente de prise en charge" };
  return {
    side: "manager",
    mine,
    title: mine ? (r.assignee.id === meId ? "À vous de répondre" : "Au tour de votre équipe") : "Au tour du gérant",
    detail: r.assignee.id === meId ? "Vous l'avez pris en charge" : `${name(r.assignee)} analyse le conseil`,
  };
}

export type StepState = "done" | "current" | "todo";
export type Step = { label: string; state: StepState; at: string | null };

// The four steps: sent, taken, in analysis (the back and forth until the end), closed. A closure
// waiting for the adviser side is the current step: closed once validated.
export function stepsOf(r: Facts): Step[] {
  const closed = r.status === "closed";
  const closing = r.status === "closing";
  const taken = r.status !== "new" && r.status !== "draft";
  const takenAt = r.history.find((h) => h.type === "request.taken" || (h.type === "request.status_changed" && h.detail?.from === "new"))?.createdAt ?? null;
  return [
    { label: "Envoyé", state: "done", at: r.submittedAt ?? r.createdAt },
    { label: "Pris en charge", state: taken ? "done" : "current", at: taken ? takenAt : null },
    { label: "En analyse", state: closed || closing ? "done" : taken ? "current" : "todo", at: null },
    // The outcome is said above the steps, in whose turn it is
    { label: closing ? "Clôture à valider" : "Clôturé", state: closed ? "done" : closing ? "current" : "todo", at: closed ? r.closedAt : null },
  ];
}

// How far the bar goes, from 0 to 1: up to the dot of the current step, all of it once closed
export function progressOf(steps: Step[]): number {
  const current = steps.findIndex((s) => s.state !== "done");
  return current === -1 ? 1 : current / (steps.length - 1);
}
