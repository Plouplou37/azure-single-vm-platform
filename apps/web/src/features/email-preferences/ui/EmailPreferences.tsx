"use client";
// The e-mails a person may turn off, on their account page: those about conseils (reminders
// included; the notifications stay in the bell) and the publications (they stay in the feed).
// Each box is saved as soon as it is ticked or unticked. The account e-mails (activation, new
// password) are always sent: nothing to choose there.
import { useState } from "react";
import { api } from "@/shared/api";
import { errorMessage } from "@/shared/lib";
import { Spinner, useToast } from "@/shared/ui";

type Choice = { path: string; label: string; help: string; on: string; off: string };

const REQUESTS: Choice = {
  path: "/profile/request-emails",
  label: "Recevoir les e-mails des conseils",
  help:
    "Du nouveau sur un conseil d'un fonds que vous suivez (nouveau conseil, réponse, changement de statut) et les relances après 5 puis 10 jours ouvrés sans activité : un lien, jamais le contenu. Sans ces e-mails, tout reste visible sous la cloche, relances comprises.",
  on: "Vous recevrez les e-mails des conseils",
  off: "Vous ne recevrez plus les e-mails des conseils",
};

const PUBLICATIONS: Choice = {
  path: "/profile/newsletter",
  label: "Recevoir les publications par e-mail",
  help: "Quand une publication vous est destinée et que son auteur l'envoie par e-mail : son titre, son résumé et un lien. Elle reste dans votre fil dans tous les cas.",
  on: "Vous recevrez les publications par e-mail",
  off: "Vous ne recevrez plus les publications par e-mail",
};

function Preference({ choice, initial, readOnly }: { choice: Choice; initial: boolean; readOnly: boolean }) {
  const toast = useToast();
  const [subscribed, setSubscribed] = useState(initial);
  const [busy, setBusy] = useState(false);

  async function change(value: boolean) {
    setBusy(true);
    const result = await api(choice.path, { subscribed: value });
    setBusy(false);
    if (!result.ok) return toast(errorMessage(result.error), "error");
    setSubscribed(value);
    toast(value ? choice.on : choice.off);
  }

  return (
    <label className={`flex items-start gap-3 text-sm ${readOnly ? "opacity-60" : "cursor-pointer"}`}>
      <input
        type="checkbox"
        checked={subscribed}
        disabled={busy || readOnly}
        onChange={(e) => void change(e.target.checked)}
        className="mt-0.5 h-4 w-4 shrink-0 accent-bleu-atlantis"
      />
      <span className="flex flex-col gap-0.5">
        <span className="inline-flex items-center gap-2 font-medium">
          {choice.label} {busy && <Spinner className="h-3.5 w-3.5" />}
        </span>
        <span className="text-xs text-content-muted">{choice.help}</span>
      </span>
    </label>
  );
}

// showRequests: for users only; administrators and auditors follow no fund, so never get them
export function EmailPreferences({
  newsletter,
  requestEmails,
  showRequests,
  readOnly = false,
}: {
  newsletter: boolean;
  requestEmails: boolean;
  showRequests: boolean;
  readOnly?: boolean;
}) {
  return (
    <div className="flex flex-col gap-4">
      {showRequests && <Preference choice={REQUESTS} initial={requestEmails} readOnly={readOnly} />}
      <Preference choice={PUBLICATIONS} initial={newsletter} readOnly={readOnly} />
    </div>
  );
}
