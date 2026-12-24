"use client";
// The lines of a conseil being written, all optional and free: what it is about (an ISIN, a ticker,
// a name, a theme such as « renforcer la tech »), a side or none, an amount as typed. Used to write
// a new conseil and to change a sent one (a new version). The API checks everything again.
import { IoAdd, IoClose } from "react-icons/io5";
import { Button, FIELD_CLASS, SELECT_CLASS } from "@/shared/ui";
import { SIDE_TEXT, type Advice, type AdviceLine } from "../model/types";

export const EMPTY_LINE: AdviceLine = { instrument: "", side: "", amount: "" };

// One line: a row from md up, a small card on phones
function LineEditor({ line, index, onChange, onRemove }: { line: AdviceLine; index: number; onChange: (l: AdviceLine) => void; onRemove: () => void }) {
  const set = (change: Partial<AdviceLine>) => onChange({ ...line, ...change });
  const n = index + 1;
  return (
    <div className="grid grid-cols-2 gap-2 rounded-md border bg-surface p-3 md:grid-cols-[3fr_1fr_1.2fr_auto] md:items-center md:border-0 md:bg-transparent md:p-0">
      <input
        aria-label={`Instrument ou thème, ligne ${n}`}
        placeholder="Instrument, ticker, ISIN ou thème"
        value={line.instrument}
        maxLength={200}
        onChange={(e) => set({ instrument: e.target.value })}
        className={`${FIELD_CLASS} col-span-2 md:col-span-1`}
      />
      <select aria-label={`Sens, ligne ${n}`} value={line.side} onChange={(e) => set({ side: e.target.value as AdviceLine["side"] })} className={SELECT_CLASS}>
        <option value="">Sens…</option>
        {(Object.entries(SIDE_TEXT) as [AdviceLine["side"], string][]).map(([v, l]) => (
          <option key={v} value={v}>
            {l}
          </option>
        ))}
      </select>
      <input aria-label={`Quantité, ligne ${n}`} value={line.amount} maxLength={100} onChange={(e) => set({ amount: e.target.value })} className={FIELD_CLASS} />
      <button
        type="button"
        onClick={onRemove}
        aria-label={`Retirer la ligne ${n}`}
        className="col-span-2 inline-flex h-9 items-center justify-center gap-1 justify-self-end rounded-md px-2 text-sm text-content-secondary hover:bg-surface-hover hover:text-theme-error md:col-span-1"
      >
        <IoClose className="h-4 w-4" aria-hidden />
        <span className="md:sr-only">Retirer</span>
      </button>
    </div>
  );
}

// Only the lines are edited: a line written before the free lines keeps its text as the ISIN
// becomes its instrument, its amount with its unit
const editable = (l: AdviceLine): AdviceLine => ({
  instrument: l.instrument || l.isin || "",
  side: l.side,
  amount: l.unit && l.amount ? `${l.amount} ${l.unit === "PCT" ? "%" : l.unit === "EUR" ? "€" : "parts"}` : l.amount,
});

export function AdviceEditor({ value, onChange }: { value: Advice; onChange: (v: Advice) => void }) {
  const lines = value.lines.length ? value.lines.map(editable) : [{ ...EMPTY_LINE }];
  const setLines = (next: AdviceLine[]) => onChange({ lines: next });
  return (
    <fieldset className="form-surface flex flex-col gap-2 p-4">
      <legend className="sr-only">Lignes</legend>
      <span className="text-xs font-medium text-content-secondary">Lignes (facultatif)</span>
      {lines.map((line, i) => (
        <LineEditor
          key={i}
          line={line}
          index={i}
          onChange={(l) => setLines(lines.map((x, j) => (j === i ? l : x)))}
          onRemove={() => setLines(lines.length > 1 ? lines.filter((_, j) => j !== i) : [{ ...EMPTY_LINE }])}
        />
      ))}
      {lines.length < 30 && (
        <Button type="button" variant="outlined" size="sm" icon={<IoAdd className="h-4 w-4" />} onClick={() => setLines([...lines, { ...EMPTY_LINE }])} className="self-start">
          Ajouter une ligne
        </Button>
      )}
    </fieldset>
  );
}
