"use client";
// A list with its column on the left, as the map of access: what the page lets one create (side),
// or, once a row is clicked, that row's sheet with what can be done to it (a cross closes it). Below
// lg the sheet opens in a dialog instead, over the list. With neither (side left out, no sheet), the
// list takes the whole width: the column appears only when something opens in it.
import type { ReactNode } from "react";
import { IoClose } from "react-icons/io5";
import { IconButton } from "./Button";
import { Dialog } from "./Dialog";
import { Card, SideLayout } from "./layout";
import { useMediaQuery } from "./useMediaQuery";

export type Sheet = { title: string; body: ReactNode; onClose: () => void } | null;

export function SheetSplit({ side, sheet, children }: { side?: ReactNode; sheet: Sheet; children: ReactNode }) {
  const wide = useMediaQuery("(min-width: 1024px)");
  const column = sheet && wide ? <SheetCard sheet={sheet} /> : side;
  return (
    <>
      {column ? (
        <SideLayout sideLabel={sheet && wide ? "Fiche" : "Créer"} side={column}>
          {children}
        </SideLayout>
      ) : (
        <div className="flex min-w-0 flex-col gap-4 lg:min-h-0 lg:flex-1 lg:overflow-y-auto lg:overscroll-contain lg:pb-1 lg:[&>*]:shrink-0">{children}</div>
      )}
      {!wide && (
        <Dialog open={sheet !== null} onClose={() => sheet?.onClose()} title={sheet?.title ?? ""}>
          {sheet?.body}
        </Dialog>
      )}
    </>
  );
}

function SheetCard({ sheet }: { sheet: NonNullable<Sheet> }) {
  return (
    <Card
      title={sheet.title}
      rail
      action={
        <IconButton label="Fermer la fiche" onClick={sheet.onClose} className="-my-2 -mr-2 h-8 w-8">
          <IoClose className="h-5 w-5" aria-hidden />
        </IconButton>
      }
    >
      {sheet.body}
    </Card>
  );
}

// One fact of a sheet: its name on the left, its value on the right
export function SheetRow({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="flex items-baseline justify-between gap-3 py-1.5 text-sm">
      <dt className="shrink-0 text-xs text-content-muted">{label}</dt>
      <dd className="min-w-0 break-words text-right">{children}</dd>
    </div>
  );
}

// A checkbox of a sheet: the change is sent as soon as it is ticked
export function Check({ checked, label, onChange }: { checked: boolean; label: string; onChange: (on: boolean) => void }) {
  return (
    <label className="flex cursor-pointer items-center gap-2 text-sm">
      <input type="checkbox" checked={checked} onChange={(e) => onChange(e.target.checked)} className="h-4 w-4 accent-bleu-atlantis" />
      {label}
    </label>
  );
}

// The button in a row's main cell: opens the row's sheet, from the keyboard too
export function RowButton({ onClick, children }: { onClick: () => void; children: ReactNode }) {
  return (
    <button
      type="button"
      onClick={(e) => {
        e.stopPropagation();
        onClick();
      }}
      className="max-w-full truncate text-left font-medium hover:text-bleu-atlantis focus:outline-none focus-visible:underline"
    >
      {children}
    </button>
  );
}
