"use client";
// One fund's sheet, in the administration's column (docs/roles-and-rights.md): rename, deactivate
// it, or move it to another range (« gamme »): who sees it is who follows its range. Its share
// classes and contacts (FundProfile). Every action goes through the API, recorded in the audit
// trail. Auditors read.
import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import type { RangeRef } from "@/entities/fund";
import { api } from "@/shared/api";
import { errorMessage } from "@/shared/lib";
import { Alert, Button, ConfirmDialog, Loading, SelectField, SheetRow, StatusPill, useToast } from "@/shared/ui";
import { FundProfile, type FundProfileData } from "./FundProfile";
import { InlineName } from "./InlineName";

type Fund = FundProfileData & { name: string; active: boolean; range: RangeRef | null };
// shared: its conseils on other funds too, once known (they would span two ranges)
type Pending = { kind: "deactivate" } | { kind: "reactivate" } | { kind: "move"; range: RangeRef; shared: number } | null;

type Props = {
  fundId: number;
  ranges: RangeRef[];
  readOnly: boolean;
  onChanged: () => void;
  onOpenRange: (rangeId: number) => void;
};

export function FundSheet({ fundId, ranges, readOnly, onChanged, onOpenRange }: Props) {
  const toast = useToast();
  const [fund, setFund] = useState<Fund | null>(null);
  const [pending, setPending] = useState<Pending>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [missing, setMissing] = useState(false);

  const load = useCallback(async () => {
    const result = await api<Fund>(`/admin/funds/${fundId}`);
    if (result.ok) setFund(result.data);
    else if (result.error === "not_found") setMissing(true);
    else setError(errorMessage(result.error));
  }, [fundId]);
  useEffect(() => void load(), [load]);

  const reload = () => {
    void load();
    onChanged();
  };

  // Sends the fund's name, state and range; a toast says how it went. true when it worked.
  async function save(change: { name?: string; active?: boolean; rangeId?: number }, done: string): Promise<boolean> {
    if (!fund) return false;
    setBusy(true);
    const result = await api(`/admin/funds/${fund.id}`, { name: fund.name, active: fund.active, ...change });
    setBusy(false);
    if (!result.ok) {
      toast(errorMessage(result.error), "error");
      return false;
    }
    toast(done);
    reload();
    return true;
  }

  // A move asks first how many of its conseils are on other funds too: the confirmation says it
  function askMove(range: RangeRef) {
    setPending({ kind: "move", range, shared: 0 });
    void api<{ count: number }>(`/admin/funds/${fundId}/shared-requests`).then((result) => {
      if (result.ok) setPending((p) => (p?.kind === "move" && p.range.id === range.id ? { ...p, shared: result.data.count } : p));
    });
  }

  async function confirmPending() {
    if (!pending) return;
    if (pending.kind === "deactivate") await save({ active: false }, "Fonds désactivé");
    else if (pending.kind === "reactivate") await save({ active: true }, "Fonds réactivé");
    else await save({ rangeId: pending.range.id }, `Fonds déplacé dans ${pending.range.name}`);
    setPending(null);
  }

  if (missing) return <Alert>Ce fonds n'existe pas.</Alert>;
  if (!fund) return error ? <Alert>{error}</Alert> : <Loading />;

  return (
    <div className="flex flex-col gap-4">
      <InlineName name={fund.name} label="Nom du fonds" readOnly={readOnly} onSave={(name) => save({ name }, "Fonds renommé")}>
        {!fund.active && <StatusPill tone="neutral">Désactivé</StatusPill>}
      </InlineName>
      <dl className="divide-y divide-border/60">
        <SheetRow label="Gamme">
          {fund.range ? (
            <button type="button" onClick={() => onOpenRange(fund.range!.id)} className="text-link">
              {fund.range.name}
            </button>
          ) : (
            <StatusPill tone="warning">Sans gamme</StatusPill>
          )}
        </SheetRow>
        <SheetRow label="Fiche">
          <Link href={`/fonds/${fund.id}`} className="text-link">
            Voir la fiche du fonds
          </Link>
        </SheetRow>
      </dl>

      {!readOnly && (
        <div className="flex flex-col gap-4 border-t pt-4">
          <SelectField
            label={fund.range ? "Déplacer dans une autre gamme" : "Mettre dans une gamme"}
            value=""
            onChange={(e) => {
              const range = ranges.find((r) => r.id === Number(e.target.value));
              if (range) askMove(range);
            }}
            required={false}
          >
            <option value="" disabled>
              Choisir…
            </option>
            {ranges
              .filter((r) => r.id !== fund.range?.id)
              .map((r) => (
                <option key={r.id} value={r.id}>
                  {r.name}
                </option>
              ))}
          </SelectField>
          <div className="flex">
            {fund.active ? (
              <Button size="sm" variant="outlined" color="danger" onClick={() => setPending({ kind: "deactivate" })}>
                Désactiver le fonds
              </Button>
            ) : (
              <Button size="sm" variant="outlined" onClick={() => setPending({ kind: "reactivate" })}>
                Réactiver le fonds
              </Button>
            )}
          </div>
        </div>
      )}

      <FundProfile fund={fund} readOnly={readOnly} onChange={reload} />

      <ConfirmDialog
        open={pending !== null}
        onClose={() => setPending(null)}
        onConfirm={() => void confirmPending()}
        busy={busy}
        title={pending?.kind === "move" ? "Changer de gamme" : pending?.kind === "reactivate" ? "Réactiver le fonds" : "Désactiver le fonds"}
        confirmLabel={pending?.kind === "move" ? "Déplacer" : pending?.kind === "reactivate" ? "Réactiver" : "Désactiver"}
        danger={pending?.kind !== "reactivate"}
      >
        {pending?.kind === "move" ? (
          <>
            <strong>{fund.name}</strong> passe dans <strong>{pending.range.name}</strong> : il sera vu par ceux qui suivent cette gamme, et plus par ceux
            {fund.range ? (
              <>
                {" "}
                de <strong>{fund.range.name}</strong>
              </>
            ) : null}{" "}
            qui ne la suivent pas. Ses conseils, documents et messages le suivent.
            {pending.shared === 1
              ? " 1 conseil porte aussi sur d'autres fonds : il sera à cheval sur deux gammes, lisible par les suiveurs des deux, et seule la gamme de son premier fonds pourra y agir."
              : pending.shared > 1
                ? ` ${pending.shared} conseils portent aussi sur d'autres fonds : ils seront à cheval sur deux gammes, lisibles par les suiveurs des deux, et seule la gamme de leur premier fonds pourra y agir.`
                : null}
          </>
        ) : pending?.kind === "reactivate" ? (
          fund.range ? (
            <>
              Ceux qui suivent <strong>{fund.range.name}</strong> le verront de nouveau, avec ses conseils, ses documents et ses communications.
            </>
          ) : (
            "Il redevient visible."
          )
        ) : (
          <>
            Les membres de <strong>{fund.name}</strong> ne le verront plus. Rien n'est supprimé : le fonds peut être réactivé.
          </>
        )}
      </ConfirmDialog>
    </div>
  );
}
