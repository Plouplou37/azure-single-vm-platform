// Data tables, after the sibling app: navy header band with white light text, thin grey rules,
// numbers in tabular figures. On phones (below md) the same markup turns into a list of cards:
// the header row is hidden and each cell shows its column name (the `label` prop) on its left.
import type { ReactNode, TdHTMLAttributes, ThHTMLAttributes } from "react";

export function Table({ children, caption }: { children: ReactNode; caption?: string }) {
  return (
    <div className="md:overflow-x-auto md:rounded-lg md:border md:bg-surface md:shadow-sm">
      <table className="block w-full border-collapse text-sm md:table">
        {caption && <caption className="sr-only">{caption}</caption>}
        {children}
      </table>
    </div>
  );
}

export function THead({ children }: { children: ReactNode }) {
  return (
    <thead className="hidden bg-primary-dark text-white md:table-header-group">
      <tr>{children}</tr>
    </thead>
  );
}

export function Th({ children, className = "", ...rest }: ThHTMLAttributes<HTMLTableCellElement>) {
  return (
    <th scope="col" className={`px-3 py-2 text-left text-xs font-light uppercase tracking-[0.08em] ${className}`} {...rest}>
      {children}
    </th>
  );
}

export function TBody({ children }: { children: ReactNode }) {
  return <tbody className="flex flex-col gap-3 md:table-row-group">{children}</tbody>;
}

// A row: a card on phones, a table row from md up.
// onClick: the whole row opens something (put a button in its main cell too, for the keyboard);
// selected: it is the one open.
export function Tr({ children, className = "", onClick, selected = false }: { children: ReactNode; className?: string; onClick?: () => void; selected?: boolean }) {
  return (
    <tr
      onClick={onClick}
      className={`flex flex-col gap-1 rounded-lg border p-3 shadow-sm md:table-row md:rounded-none md:border-0 md:border-b md:p-0 md:shadow-none md:last:border-b-0 ${
        selected ? "border-bleu-atlantis/40 bg-bleu-atlantis/5" : "bg-surface md:hover:bg-surface-bg"
      } ${onClick ? "cursor-pointer" : ""} ${className}`}
    >
      {children}
    </tr>
  );
}

// label: the column name, shown in front of the value on phones only.
// main: the cell that titles the card on phones (no label, larger text).
export function Td({
  label,
  main = false,
  className = "",
  children,
  ...rest
}: { label?: string; main?: boolean } & TdHTMLAttributes<HTMLTableCellElement>) {
  const phoneLabel = label && !main ? "before:mr-3 before:shrink-0 before:text-xs before:text-content-muted before:content-[attr(data-label)]" : "";
  return (
    <td
      data-label={label}
      className={`flex min-w-0 items-baseline justify-between gap-2 md:table-cell md:px-3 md:py-2 md:align-middle md:before:content-none ${
        main ? "text-base md:text-sm" : ""
      } ${phoneLabel} ${className}`}
      {...rest}
    >
      {children}
    </td>
  );
}
