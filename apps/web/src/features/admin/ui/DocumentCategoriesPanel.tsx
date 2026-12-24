"use client";
// The common categories of official documents (every fund has them): add, rename, order,
// deactivate (no more deposits; kept while they hold documents). « Autres » receives the documents
// deposited without a category: never deactivated, always last. A fund's lead managers add the
// fund's own categories from its page. Auditors see the list only.
import { useCallback, useEffect, useState, type FormEvent } from "react";
import { IoArrowDown, IoArrowUp } from "react-icons/io5";
import { api } from "@/shared/api";
import { errorMessage } from "@/shared/lib";
import { Alert, Button, Card, ConfirmDialog, Dialog, EmptyState, Loading, SideLayout, StatusPill, TextField, useToast } from "@/shared/ui";

type Category = { id: number; name: string; active: boolean; isDefault: boolean; documents: number };

export function DocumentCategoriesPanel({ readOnly }: { readOnly: boolean }) {
  const toast = useToast();
  const [categories, setCategories] = useState<Category[] | null>(null);
  const [error, setError] = useState("");
  const [renaming, setRenaming] = useState<Category | null>(null);
  const [renameError, setRenameError] = useState("");
  const [deactivating, setDeactivating] = useState<Category | null>(null); // confirmed first; reactivating acts at once
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    const result = await api<Category[]>("/admin/document-categories");
    if (result.ok) setCategories(result.data);
    else setError(errorMessage(result.error));
  }, []);
  useEffect(() => void load(), [load]);

  async function send(path: string, body: unknown, done: string): Promise<string> {
    setBusy(true);
    const result = await api(path, body);
    setBusy(false);
    if (!result.ok) return errorMessage(result.error);
    toast(done);
    void load();
    return "";
  }

  async function create(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const formElement = event.currentTarget;
    const message = await send("/admin/document-categories", { name: new FormData(formElement).get("name") }, "Catégorie ajoutée");
    setError(message);
    if (!message) formElement.reset();
  }

  async function rename(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!renaming) return;
    const message = await send(`/admin/document-categories/${renaming.id}`, { name: new FormData(event.currentTarget).get("name") }, "Catégorie renommée");
    setRenameError(message);
    if (!message) setRenaming(null);
  }

  const toastError = (message: string) => message && toast(message, "error");
  const ordered = categories?.filter((c) => !c.isDefault) ?? [];

  async function deactivate() {
    if (!deactivating) return;
    toastError(await send(`/admin/document-categories/${deactivating.id}`, { active: false }, `${deactivating.name} désactivée`));
    setDeactivating(null);
  }

  return (
    <>
      <SideLayout
        sideLabel="Créer"
        side={
          <Card title={readOnly ? "Catégories" : "Nouvelle catégorie"} rail>
            {!readOnly && (
              <form onSubmit={create} className="flex flex-col gap-4">
                <TextField label="Nom" name="name" maxLength={100} placeholder="Lettres aux porteurs" />
                <Button type="submit" busy={busy && !renaming && !deactivating}>
                  Ajouter
                </Button>
              </form>
            )}
            <Alert>{error}</Alert>
          </Card>
        }
      >
        {!categories ? (
          <Loading />
        ) : categories.length === 0 ? (
          <EmptyState>Aucune catégorie.</EmptyState>
        ) : (
          <ul className="flex flex-col divide-y rounded-lg border bg-surface">
            {categories.map((c) => {
              const index = ordered.findIndex((o) => o.id === c.id);
              return (
                <li key={c.id} className="flex flex-col gap-2 px-4 py-3 sm:flex-row sm:items-center sm:justify-between">
                  <div className="flex min-w-0 flex-wrap items-center gap-2">
                    <span className={`font-medium ${c.active ? "" : "text-content-secondary"}`}>{c.name}</span>
                    {c.isDefault && <StatusPill tone="info">Par défaut</StatusPill>}
                    {!c.active && <StatusPill tone="neutral">Désactivée</StatusPill>}
                    <span className="text-xs text-content-muted">
                      {c.documents} document{c.documents > 1 ? "s" : ""} en vigueur
                    </span>
                  </div>
                  {!readOnly && (
                    <div className="flex flex-wrap gap-2">
                      {!c.isDefault && (
                        <>
                          <Button
                            size="sm"
                            variant="outlined"
                            aria-label={`Monter ${c.name}`}
                            disabled={busy || index <= 0}
                            onClick={() => void send(`/admin/document-categories/${c.id}/move`, { direction: "up" }, `${c.name} remontée`).then(toastError)}
                          >
                            <IoArrowUp className="h-4 w-4" aria-hidden />
                          </Button>
                          <Button
                            size="sm"
                            variant="outlined"
                            aria-label={`Descendre ${c.name}`}
                            disabled={busy || index === ordered.length - 1}
                            onClick={() => void send(`/admin/document-categories/${c.id}/move`, { direction: "down" }, `${c.name} descendue`).then(toastError)}
                          >
                            <IoArrowDown className="h-4 w-4" aria-hidden />
                          </Button>
                        </>
                      )}
                      <Button
                        size="sm"
                        variant="outlined"
                        onClick={() => {
                          setRenameError("");
                          setRenaming(c);
                        }}
                      >
                        Renommer
                      </Button>
                      {!c.isDefault && (
                        <Button
                          size="sm"
                          variant="outlined"
                          color={c.active ? "danger" : "primary"}
                          disabled={busy}
                          onClick={() =>
                            c.active
                              ? setDeactivating(c)
                              : void send(`/admin/document-categories/${c.id}`, { active: true }, `${c.name} réactivée`).then(toastError)
                          }
                        >
                          {c.active ? "Désactiver" : "Réactiver"}
                        </Button>
                      )}
                    </div>
                  )}
                </li>
              );
            })}
          </ul>
        )}
      </SideLayout>

      <Dialog
        open={renaming !== null}
        onClose={() => !busy && setRenaming(null)}
        title="Renommer la catégorie"
        actions={
          <>
            <Button variant="outlined" onClick={() => setRenaming(null)} disabled={busy} fullWidth className="sm:w-auto">
              Annuler
            </Button>
            <Button type="submit" form="rename-category" busy={busy} fullWidth className="sm:w-auto">
              Renommer
            </Button>
          </>
        }
      >
        <form id="rename-category" onSubmit={rename} className="flex flex-col gap-4" key={renaming?.id ?? 0}>
          <Alert>{renameError}</Alert>
          <TextField label="Nom" name="name" maxLength={100} defaultValue={renaming?.name ?? ""} />
        </form>
      </Dialog>

      <ConfirmDialog
        open={deactivating !== null}
        onClose={() => setDeactivating(null)}
        onConfirm={() => void deactivate()}
        busy={busy}
        title="Désactiver la catégorie"
        confirmLabel="Désactiver"
      >
        Plus aucun document ne pourra être déposé dans <strong>{deactivating?.name}</strong>, dans aucun fonds. Les documents qu'elle contient y restent, et
        elle reste affichée tant qu'elle en contient. Vous pourrez la réactiver.
      </ConfirmDialog>
    </>
  );
}
