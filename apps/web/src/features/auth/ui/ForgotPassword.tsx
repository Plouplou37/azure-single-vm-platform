"use client";
// Forgotten password: always the same answer, so the page does not reveal which addresses have an account
import { useState, type FormEvent } from "react";
import { AuthShell } from "./AuthShell";
import { api } from "@/shared/api";
import { errorMessage } from "@/shared/lib";
import { Alert, Button, TextField } from "@/shared/ui";

export function ForgotPassword() {
  const [sent, setSent] = useState(false);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy(true);
    setError("");
    const result = await api("/account/forgot", { email: new FormData(event.currentTarget).get("email") });
    setBusy(false);
    if (result.ok) setSent(true);
    else setError(errorMessage(result.error));
  }

  return (
    <AuthShell title="Mot de passe oublié">
      {sent ? (
        <Alert tone="success">
          Si un compte actif correspond à cette adresse, un e-mail vient d'être envoyé avec un lien valable 1 heure. Le code de
          votre application d'authentification vous sera demandé.
        </Alert>
      ) : (
        <form onSubmit={submit} className="flex flex-col gap-5">
          <Alert>{error}</Alert>
          <TextField label="Adresse e-mail" name="email" type="email" autoComplete="username" autoFocus />
          <Button type="submit" busy={busy} fullWidth>
            Recevoir un lien
          </Button>
        </form>
      )}
      <a href="/connexion" className="text-link text-center text-sm">
        Retour à la connexion
      </a>
    </AuthShell>
  );
}
