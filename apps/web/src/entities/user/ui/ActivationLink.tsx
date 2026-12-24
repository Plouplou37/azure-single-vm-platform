"use client";
// The activation link of a new account (or a new link), to copy and send to the person:
// valid 72 hours, single use. Shown to whoever created the account.
import { useState } from "react";
import { IoCheckmark, IoCopyOutline } from "react-icons/io5";
import { Button } from "@/shared/ui";

export type ActivationLinkResult = { email: string; link: string; emailSent: boolean };

export function ActivationLink({ result }: { result: ActivationLinkResult }) {
  const [copied, setCopied] = useState(false);
  return (
    <div className="alert alert-success flex flex-col gap-2 !text-content">
      <p className="text-sm">
        Lien d'activation pour <strong>{result.email}</strong>, valable 72 heures, utilisable une seule fois.{" "}
        {result.emailSent ? "Il lui a aussi été envoyé par e-mail." : "Transmettez-le-lui vous-même : l'envoi d'e-mails n'est pas encore en place."}
      </p>
      <div className="flex flex-col gap-2 sm:flex-row">
        <input
          readOnly
          value={result.link}
          onFocus={(e) => e.currentTarget.select()}
          aria-label="Lien d'activation"
          className="min-w-0 flex-1 rounded-md border bg-surface px-2 py-1.5 font-mono text-xs"
        />
        <Button
          size="sm"
          variant="outlined"
          icon={copied ? <IoCheckmark className="h-4 w-4" /> : <IoCopyOutline className="h-4 w-4" />}
          onClick={() => void navigator.clipboard.writeText(result.link).then(() => setCopied(true))}
        >
          {copied ? "Copié" : "Copier"}
        </Button>
      </div>
    </div>
  );
}
