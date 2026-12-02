"use client";
// New password: the e-mail link alone is not enough, the authenticator code (or a recovery code) is required
import { useEffect, useState, type FormEvent } from "react";
import { AuthShell } from "./AuthShell";
import { api } from "@/shared/api";
import { errorMessage } from "@/shared/lib";
import { Alert, Button, ButtonLink, Loading, Note, TextField } from "@/shared/ui";

export function ResetPassword({ token }: { token: string }) {
  const [email, setEmail] = useState<string | null>(null);
  const [done, setDone] = useState(false);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    void api<{ email: string }>(`/account/reset?token=${encodeURIComponent(token)}`).then((result) =>
      result.ok ? setEmail(result.data.email) : setError(errorMessage(result.error)),
    );
  }, [token]);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    if (form.get("password") !== form.get("confirm")) return setError(errorMessage("passwords_differ"));
    setBusy(true);
    setError("");
    const result = await api("/account/reset", { token, password: form.get("password"), code: form.get("code") });
    setBusy(false);
    if (result.ok) setDone(true);
    else setError(errorMessage(result.error));
  }

  if (done) {
    return (
      <AuthShell title="Mot de passe changé">
        <Alert tone="success">Votre mot de passe a été changé et vos autres sessions ont été fermées.</Alert>
        <ButtonLink href="/connexion" fullWidth>
          Me connecter
        </ButtonLink>
      </AuthShell>
    );
  }

  return (
    <AuthShell title="Nouveau mot de passe">
      {!email ? (
        error ? <Alert>{error}</Alert> : <Loading />
      ) : (
        <form onSubmit={submit} className="flex flex-col gap-5">
          <Note>
            Compte : <strong className="text-content">{email}</strong>
          </Note>
          <Alert>{error}</Alert>
          <TextField label="Nouveau mot de passe" help="12 caractères minimum" name="password" type="password" autoComplete="new-password" minLength={12} />
          <TextField label="Confirmez le mot de passe" name="confirm" type="password" autoComplete="new-password" minLength={12} />
          <TextField label="Code de l'application ou code de secours" name="code" autoComplete="one-time-code" maxLength={11} />
          <Button type="submit" busy={busy} fullWidth>
            Changer le mot de passe
          </Button>
        </form>
      )}
    </AuthShell>
  );
}
