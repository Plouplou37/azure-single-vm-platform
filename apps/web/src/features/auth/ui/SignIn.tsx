"use client";
// Sign-in: e-mail and password, then the 6-digit code from the authenticator app (or a recovery code)
import { useState, type FormEvent } from "react";
import { AuthShell } from "./AuthShell";
import { api } from "@/shared/api";
import { errorMessage } from "@/shared/lib";
import { Alert, Button, Note, TextField } from "@/shared/ui";

export function SignIn() {
  const [step, setStep] = useState<"password" | "code">("password");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    setBusy(true);
    setError("");

    if (step === "password") {
      const result = await api("/auth/login", { email: form.get("email"), password: form.get("password") });
      setBusy(false);
      if (result.ok) setStep("code");
      else setError(errorMessage(result.error));
      return;
    }

    const result = await api("/auth/code", { code: form.get("code") });
    if (result.ok) {
      window.location.assign("/"); // full reload: the platform reads the new session
      return;
    }
    setBusy(false);
    setError(errorMessage(result.error));
    if (result.error === "sign_in_again") setStep("password");
  }

  return (
    <AuthShell title="Connexion">
      <Alert>{error}</Alert>
      <form onSubmit={submit} className="flex flex-col gap-5" key={step}>
        {step === "password" ? (
          <>
            <TextField label="Adresse e-mail" name="email" type="email" autoComplete="username" autoFocus />
            <div className="flex flex-col gap-1.5">
              <TextField label="Mot de passe" name="password" type="password" autoComplete="current-password" />
              <a href="/mot-de-passe-oublie" className="text-link self-end text-sm">
                Mot de passe oublié ?
              </a>
            </div>
          </>
        ) : (
          <>
            <Note>Saisissez le code à 6 chiffres affiché par votre application d'authentification, ou un code de secours.</Note>
            <TextField label="Code" name="code" autoComplete="one-time-code" inputMode="text" autoFocus maxLength={11} />
          </>
        )}
        <Button type="submit" busy={busy} fullWidth>
          {step === "password" ? "Continuer" : "Se connecter"}
        </Button>
      </form>
      {step === "code" && (
        <button type="button" onClick={() => setStep("password")} className="text-link text-center text-sm">
          Recommencer avec un autre compte
        </button>
      )}
    </AuthShell>
  );
}
