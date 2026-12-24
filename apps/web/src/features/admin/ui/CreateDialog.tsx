"use client";
// What the administration creates (docs/roles-and-rights.md), each in a dialog: a range of funds
// (« gamme »), a fund in a range, an organisation, an account (with its activation link). `request`
// says which, and what to start from (the range of a new fund, the organisation of a new account).
// Once created, onCreated says what to open next.
import { useRef, useState, type FormEvent } from "react";
import type { RangeRef } from "@/entities/fund";
import { ActivationLink, ROLE_LABEL, type AccountRole, type ActivationLinkResult } from "@/entities/user";
import { api } from "@/shared/api";
import { errorMessage } from "@/shared/lib";
import { Alert, Button, ConfirmDialog, Dialog, SelectField, TextField, useToast } from "@/shared/ui";
import type { Created, OrganisationRef } from "../model/types";
import { TypeOptions } from "./OrganisationSheet";

export type CreateRequest =
  | { kind: "range" }
  | { kind: "fund"; rangeId?: number }
  | { kind: "organisation" }
  | { kind: "account"; organisationId?: number }
  | null;

const TITLES = { range: "Nouvelle gamme", fund: "Nouveau fonds", organisation: "Nouvelle organisation", account: "Nouveau compte" } as const;

// A new account: its type, e-mail, name and, for a user, its organisation; then its activation link
export function NewAccountForm({
  organisations,
  organisationId,
  onCreated,
}: {
  organisations: OrganisationRef[];
  organisationId?: number;
  onCreated: (id: number) => void;
}) {
  const toast = useToast();
  const formRef = useRef<HTMLFormElement>(null);
  const [role, setRole] = useState<AccountRole>("user"); // decides the fields shown
  const [pending, setPending] = useState<{ role: AccountRole; email: string } | null>(null); // an administrator or an auditor, to confirm
  const [link, setLink] = useState<ActivationLinkResult | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  // A user is created at once; an administrator or an auditor sees everything: confirmed first
  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (role === "user") void create();
    else setPending({ role, email: String(new FormData(event.currentTarget).get("email") ?? "") });
  }

  async function create() {
    const formElement = formRef.current;
    if (!formElement) return;
    const form = new FormData(formElement);
    setBusy(true);
    setError("");
    setLink(null);
    const email = String(form.get("email") ?? "");
    const result = await api<{ id: number; link: string; emailSent: boolean }>("/admin/users", {
      email,
      name: form.get("name"),
      role,
      organisationId: role === "user" && form.get("organisationId") ? Number(form.get("organisationId")) : null,
    });
    setBusy(false);
    setPending(null);
    if (!result.ok) return setError(errorMessage(result.error));
    setLink({ email, link: result.data.link, emailSent: result.data.emailSent });
    toast(`Compte créé pour ${email}`);
    formElement.reset();
    setRole("user");
    onCreated(result.data.id);
  }

  return (
    <div className="flex flex-col gap-4">
      <form ref={formRef} onSubmit={submit} className="flex flex-col gap-4">
        <SelectField label="Type de compte" name="role" value={role} onChange={(e) => setRole(e.target.value as AccountRole)}>
          {(["user", "admin", "auditor"] as const).map((r) => (
            <option key={r} value={r}>
              {ROLE_LABEL[r]}
            </option>
          ))}
        </SelectField>
        <TextField label="Adresse e-mail" name="email" type="email" autoComplete="off" />
        <TextField label="Nom" name="name" required={false} maxLength={200} />
        {role === "user" && (
          <SelectField label="Organisation" name="organisationId" defaultValue={organisationId ?? ""}>
            <option value="" disabled>
              Choisir…
            </option>
            {organisations
              .filter((o) => o.active)
              .map((o) => (
                <option key={o.id} value={o.id}>
                  {o.name}
                </option>
              ))}
          </SelectField>
        )}
        <Button type="submit" busy={busy}>
          Créer
        </Button>
      </form>
      <Alert>{error}</Alert>
      {link && <ActivationLink result={link} />}
      <ConfirmDialog
        open={pending !== null}
        onClose={() => setPending(null)}
        onConfirm={() => void create()}
        busy={busy}
        title={pending?.role === "auditor" ? "Créer un auditeur" : "Créer un administrateur"}
        confirmLabel="Créer"
        danger={pending?.role !== "auditor"}
      >
        {pending?.role === "auditor" ? (
          <>
            <strong>{pending.email}</strong> verra toutes les données de la plateforme, journal d'audit compris, sans rien pouvoir modifier. Un lien
            d'activation lui est envoyé.
          </>
        ) : (
          <>
            <strong>{pending?.email}</strong> aura tous les droits sur la plateforme : comptes, organisations, gammes, fonds et accès. Un lien d'activation
            lui est envoyé.
          </>
        )}
      </ConfirmDialog>
    </div>
  );
}

// A range, a fund or an organisation: a name (and a range, a type), then created
function SimpleForm({
  request,
  ranges,
  onDone,
}: {
  request: Exclude<NonNullable<CreateRequest>, { kind: "account" }>;
  ranges: RangeRef[];
  onDone: (created: Created) => void;
}) {
  const toast = useToast();
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  async function create(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    setBusy(true);
    setError("");
    const [path, body, done] =
      request.kind === "range"
        ? ["/admin/ranges", { name: form.get("name") }, "Gamme créée"]
        : request.kind === "fund"
          ? ["/admin/funds", { name: form.get("name"), rangeId: Number(form.get("rangeId")) }, "Fonds créé"]
          : ["/admin/organisations", { name: form.get("name"), type: form.get("type") }, "Organisation créée"];
    const result = await api<{ id: number }>(path, body);
    setBusy(false);
    if (!result.ok) return setError(errorMessage(result.error));
    toast(done);
    onDone({ kind: request.kind, id: result.data.id });
  }

  return (
    <form id="admin-create" onSubmit={create} className="flex flex-col gap-4">
      <Alert>{error}</Alert>
      <TextField
        label={request.kind === "range" ? "Nom de la gamme" : request.kind === "fund" ? "Nom du fonds" : "Nom"}
        name="name"
        maxLength={200}
        autoComplete="off"
      />
      {request.kind === "fund" && (
        <SelectField label="Gamme" name="rangeId" defaultValue={request.rangeId ?? ""}>
          <option value="" disabled>
            Choisir…
          </option>
          {ranges.map((r) => (
            <option key={r.id} value={r.id}>
              {r.name}
            </option>
          ))}
        </SelectField>
      )}
      {request.kind === "organisation" && (
        <SelectField label="Type" name="type" defaultValue="cgp">
          <TypeOptions />
        </SelectField>
      )}
      <Button type="submit" busy={busy} className="self-start">
        Créer
      </Button>
    </form>
  );
}

type Props = {
  request: CreateRequest;
  ranges: RangeRef[];
  organisations: OrganisationRef[];
  onClose: () => void;
  onCreated: (created: Created) => void; // the dialog closes after a range, a fund or an organisation
};

export function CreateDialog({ request, ranges, organisations, onClose, onCreated }: Props) {
  return (
    <Dialog open={request !== null} onClose={onClose} title={request ? TITLES[request.kind] : ""}>
      {/* key: a new form each time the dialog opens */}
      {request?.kind === "account" ? (
        <NewAccountForm
          key={`account-${request.organisationId ?? ""}`}
          organisations={organisations}
          organisationId={request.organisationId}
          onCreated={(id) => onCreated({ kind: "account", id })}
        />
      ) : request ? (
        <SimpleForm
          key={request.kind}
          request={request}
          ranges={ranges}
          onDone={(created) => {
            onClose();
            onCreated(created);
          }}
        />
      ) : null}
    </Dialog>
  );
}
