"use client";
// Account activation: choose a password, scan the QR code, confirm with a first code,
// then keep the recovery codes (shown only once).
import { useEffect, useState, type FormEvent } from "react";
import { IoDownloadOutline } from "react-icons/io5";
import { AuthShell } from "./AuthShell";
import { api } from "@/shared/api";
import { errorMessage } from "@/shared/lib";
import { Alert, Button, ButtonLink, Loading, Note, TextField } from "@/shared/ui";

type Account = { email: string; name: string };
type Qr = { qr: string; secret: string };

function Step({ n, children }: { n: number; children: React.ReactNode }) {
  return (
    <div className="flex items-center gap-2">
      <span className="font-mono text-xs text-bleu-atlantis">0{n}</span>
      <span className="eyebrow-content">{children}</span>
      <span className="hairline-gradient h-px flex-grow opacity-50" aria-hidden />
    </div>
  );
}

export function Activation({ token }: { token: string }) {
  const [account, setAccount] = useState<Account | null>(null);
  const [qr, setQr] = useState<Qr | null>(null);
  const [codes, setCodes] = useState<string[] | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  // Whose account, and a QR code: a new secret each time the page opens, the last one counts
  useEffect(() => {
    void (async () => {
      const info = await api<Account>(`/account/activation?token=${encodeURIComponent(token)}`);
      if (!info.ok) return setError(errorMessage(info.error));
      setAccount(info.data);
      const result = await api<Qr>("/account/activation/qr", { token });
      if (result.ok) setQr(result.data);
      else setError(errorMessage(result.error));
    })();
  }, [token]);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    if (form.get("password") !== form.get("confirm")) return setError(errorMessage("passwords_differ"));
    setBusy(true);
    setError("");
    const result = await api<{ recoveryCodes: string[] }>("/account/activation", {
      token,
      password: form.get("password"),
      code: form.get("code"),
    });
    setBusy(false);
    if (result.ok) setCodes(result.data.recoveryCodes);
    else setError(errorMessage(result.error));
  }

  function download() {
    const text = `Overlook - codes de secours de ${account?.email}\nChaque code ne sert qu'une fois.\n\n${codes?.join("\n")}\n`;
    const link = document.createElement("a");
    link.href = URL.createObjectURL(new Blob([text], { type: "text/plain" }));
    link.download = "overlook-codes-de-secours.txt";
    link.click();
    URL.revokeObjectURL(link.href);
  }

  if (codes) {
    return (
      <AuthShell title="Compte activé">
        <Alert tone="warning">
          Gardez ces <strong>codes de secours</strong> en lieu sûr : si vous perdez votre téléphone, chacun remplace une fois le code de
          l'application. Ils ne seront plus jamais affichés.
        </Alert>
        <ol className="form-surface grid grid-cols-2 gap-x-4 gap-y-2 p-4 font-mono text-sm">
          {codes.map((code) => (
            <li key={code}>{code}</li>
          ))}
        </ol>
        <Button variant="outlined" onClick={download} icon={<IoDownloadOutline className="h-4 w-4" />} fullWidth>
          Télécharger les codes
        </Button>
        <ButtonLink href="/connexion" fullWidth>
          J'ai gardé mes codes, me connecter
        </ButtonLink>
      </AuthShell>
    );
  }

  if (!account) {
    return <AuthShell title="Activation du compte">{error ? <Alert>{error}</Alert> : <Loading />}</AuthShell>;
  }

  return (
    <AuthShell title="Activation du compte">
      <Note className="text-center">
        Compte : <strong className="text-content">{account.email}</strong>
      </Note>
      <Alert>{error}</Alert>
      <form onSubmit={submit} className="flex flex-col gap-5">
        <Step n={1}>Mot de passe</Step>
        <TextField label="Mot de passe" help="12 caractères minimum" name="password" type="password" autoComplete="new-password" minLength={12} />
        <TextField label="Confirmez le mot de passe" name="confirm" type="password" autoComplete="new-password" minLength={12} />

        <Step n={2}>Application d'authentification</Step>
        <Note>
          Scannez ce QR code avec une application d'authentification (Microsoft Authenticator, Google Authenticator…), puis saisissez le
          code à 6 chiffres qu'elle affiche.
        </Note>
        {qr ? (
          <>
            <img src={qr.qr} alt="QR code à scanner avec l'application d'authentification" className="mx-auto h-48 w-48 rounded-md border p-1" />
            <details className="text-xs text-content-secondary">
              <summary className="cursor-pointer">Impossible de scanner ? Saisir la clé à la main</summary>
              <code className="mt-1 block break-all font-mono">{qr.secret}</code>
            </details>
          </>
        ) : (
          <Loading>Préparation du QR code…</Loading>
        )}
        <TextField label="Code à 6 chiffres" name="code" autoComplete="one-time-code" inputMode="numeric" pattern="[0-9 ]{6,7}" maxLength={7} />

        <Button type="submit" busy={busy} fullWidth>
          Activer mon compte
        </Button>
      </form>
    </AuthShell>
  );
}
