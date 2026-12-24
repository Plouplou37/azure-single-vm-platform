"use client";
// Deleting a range of funds (« gamme »), only once it holds no fund (docs/roles-and-rights.md):
// the confirmation, then the API. Its organisations are unlinked and its followers stop following
// it; its past accesses stay in the history.
import { useState } from "react";
import { api } from "@/shared/api";
import { errorMessage } from "@/shared/lib";
import { ConfirmDialog, useToast } from "@/shared/ui";

export type RangeToDelete = { id: number; name: string } | null;

// The menu entry, shared by the range's sheet and the map's right click
export const deleteRangeAction = (funds: number, onClick: () => void) => ({
  label: "Supprimer la gamme",
  danger: true,
  disabled: funds > 0,
  hint: "Déplacez d'abord ses fonds dans une autre gamme",
  onClick,
});

export function DeleteRangeDialog({ range, onClose, onDeleted }: { range: RangeToDelete; onClose: () => void; onDeleted: (id: number) => void }) {
  const toast = useToast();
  const [busy, setBusy] = useState(false);

  async function remove() {
    if (!range) return;
    setBusy(true);
    const result = await api(`/admin/ranges/${range.id}/delete`, {});
    setBusy(false);
    onClose();
    if (!result.ok) return toast(errorMessage(result.error), "error");
    toast(`${range.name} est supprimée`);
    onDeleted(range.id);
  }

  return (
    <ConfirmDialog open={range !== null} onClose={onClose} onConfirm={() => void remove()} busy={busy} title="Supprimer la gamme" confirmLabel="Supprimer">
      <strong>{range?.name}</strong> disparaît de la plateforme : ses organisations sont détachées et ceux qui la suivent ne la suivent plus. Ses accès
      passés restent dans l'historique, et la suppression est notée dans le journal d'audit.
    </ConfirmDialog>
  );
}
