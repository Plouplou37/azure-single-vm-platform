"use client";
// A name that renames in place: the name with a pencil; a click turns it into a field (Entrée saves,
// Échap cancels). Read-only: the name alone. A sheet's title, or (heading false) the value of one of
// its rows, aligned right.
import { useState, type FormEvent, type ReactNode } from "react";
import { IoCheckmark, IoClose, IoPencil } from "react-icons/io5";
import { FIELD_CLASS, IconButton } from "@/shared/ui";

type Props = {
  name: string;
  label: string; // what the field is, for screen readers: « Nom de la gamme »
  readOnly: boolean;
  onSave: (name: string) => Promise<boolean>; // true: saved, the field closes
  children?: ReactNode; // after the name: pills
  menu?: ReactNode; // at the far right: the sheet's « ⋯ »
  heading?: boolean; // false: a row's value (SheetRow) instead of the sheet's title
};

export function InlineName({ name, label, readOnly, onSave, children, menu, heading = true }: Props) {
  const [editing, setEditing] = useState(false);
  const [busy, setBusy] = useState(false);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const value = String(new FormData(event.currentTarget).get("name") ?? "").trim();
    if (!value || value === name) return setEditing(false);
    setBusy(true);
    const saved = await onSave(value);
    setBusy(false);
    if (saved) setEditing(false);
  }

  if (editing) {
    return (
      <form onSubmit={submit} className={`flex items-center gap-1 ${heading ? "" : "justify-end"}`}>
        <input
          name="name"
          defaultValue={name}
          maxLength={200}
          aria-label={label}
          autoFocus
          onKeyDown={(e) => e.key === "Escape" && setEditing(false)}
          className={`${FIELD_CLASS} min-w-0 flex-1 py-1.5`}
        />
        <IconButton label="Enregistrer" type="submit" disabled={busy} className="h-8 w-8 shrink-0">
          <IoCheckmark className="h-5 w-5" aria-hidden />
        </IconButton>
        <IconButton label="Annuler" onClick={() => setEditing(false)} className="h-8 w-8 shrink-0">
          <IoClose className="h-5 w-5" aria-hidden />
        </IconButton>
      </form>
    );
  }
  return (
    <div className={`flex min-w-0 items-center gap-2 ${heading ? "" : "justify-end"}`}>
      {heading ? (
        <h3 className="min-w-0 truncate text-base font-medium">{name}</h3>
      ) : (
        <span className={`min-w-0 truncate ${name ? "" : "text-content-muted"}`}>{name || "—"}</span>
      )}
      {children}
      {!readOnly && (
        <IconButton label={`Renommer : ${label.toLowerCase()}`} onClick={() => setEditing(true)} className="h-7 w-7 shrink-0 text-content-muted">
          <IoPencil className="h-4 w-4" aria-hidden />
        </IconButton>
      )}
      {menu && <div className="ml-auto">{menu}</div>}
    </div>
  );
}
