"use client";
// The funds a conseil is about: a range (« gamme ») among those the adviser follows, then one or
// more of its funds, or the whole range at once. One conversation for all of them.
import type { MyFund, RangeRef } from "@/entities/fund";
import { SelectField, TextField } from "@/shared/ui";

export type RangeGroup = { range: RangeRef; funds: MyFund[] };

const BOX = "h-4 w-4 shrink-0 accent-bleu-atlantis";

export function FundPicker({
  groups,
  rangeId,
  fundIds,
  onChange,
}: {
  groups: RangeGroup[];
  rangeId: number | null;
  fundIds: number[];
  onChange: (rangeId: number | null, fundIds: number[]) => void;
}) {
  const group = groups.find((g) => g.range.id === rangeId) ?? null;
  const all = group !== null && group.funds.every((f) => fundIds.includes(f.id));
  const chooseRange = (id: number | null) => {
    const next = groups.find((g) => g.range.id === id);
    onChange(id, next && next.funds.length === 1 ? [next.funds[0]!.id] : []);
  };
  const toggle = (id: number, yes: boolean) => onChange(rangeId, yes ? [...fundIds, id] : fundIds.filter((f) => f !== id));

  return (
    <div className="flex flex-col gap-3">
      {groups.length > 1 ? (
        <SelectField label="Gamme" value={rangeId ?? ""} onChange={(e) => chooseRange(e.target.value ? Number(e.target.value) : null)} className="sm:max-w-md">
          <option value="" disabled>
            Choisir…
          </option>
          {groups.map((g) => (
            <option key={g.range.id} value={g.range.id}>
              {g.range.name}
            </option>
          ))}
        </SelectField>
      ) : (
        group && group.funds.length > 1 && <TextField label="Gamme" value={group.range.name} disabled required={false} className="sm:max-w-md" />
      )}

      {group &&
        (group.funds.length === 1 ? (
          <TextField label="Fonds" value={group.funds[0]!.name} disabled required={false} className="sm:max-w-md" />
        ) : (
          <fieldset className="flex flex-col gap-2">
            <legend className="mb-1 text-xs font-medium text-content-secondary">
              Fonds<span className="ml-0.5 text-theme-error">*</span>
            </legend>
            <label className="flex cursor-pointer items-center gap-2 text-sm font-medium">
              <input type="checkbox" checked={all} onChange={(e) => onChange(rangeId, e.target.checked ? group.funds.map((f) => f.id) : [])} className={BOX} />
              Toute la gamme
            </label>
            <div className="grid gap-x-4 gap-y-2 border-l pl-4 sm:grid-cols-2">
              {group.funds.map((f) => (
                <label key={f.id} className="flex min-w-0 cursor-pointer items-center gap-2 text-sm">
                  <input type="checkbox" checked={fundIds.includes(f.id)} onChange={(e) => toggle(f.id, e.target.checked)} className={BOX} />
                  <span className="truncate">{f.name}</span>
                </label>
              ))}
            </div>
          </fieldset>
        ))}
    </div>
  );
}
