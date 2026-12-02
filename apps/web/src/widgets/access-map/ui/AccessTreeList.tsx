"use client";
// The map of access on a phone: the same tree as a list whose branches open and close (a graph
// is not readable at 375 px). A search shows only the way to what it finds. A tap on a range, a
// fund, an organisation or a person opens its detail.
import { IoChevronForward } from "react-icons/io5";
import type { TreeNode } from "../model/tree";

type Props = {
  root: TreeNode;
  filter: { matches: ReadonlySet<string>; open: ReadonlySet<string> } | null; // a search is going on
  onSelect: (node: TreeNode) => void;
};

function Line({ node, onSelect, match }: { node: TreeNode; onSelect: (n: TreeNode) => void; match: boolean }) {
  const selectable = node.kind !== "root";
  const marks = [
    node.flags.lead && "gérant principal",
    node.flags.noFund && "aucune gamme",
    node.flags.unlinked && "à régulariser",
    node.flags.empty && "vide",
    node.flags.inactive && "désactivé",
  ].filter(Boolean);
  const text = (
    <span className="min-w-0 flex-1">
      <span className={`block truncate text-sm ${match ? "font-semibold text-bleu-atlantis" : "font-medium"}`}>{node.label}</span>
      <span className="block truncate text-xs text-content-secondary">
        {node.detail}
        {marks.length ? ` · ${marks.join(" · ")}` : ""}
      </span>
    </span>
  );
  if (!selectable) return text;
  return (
    <button
      type="button"
      onClick={(e) => {
        e.preventDefault(); // inside a <summary>: show the detail, do not toggle the branch
        onSelect(node);
      }}
      className="flex min-h-10 min-w-0 flex-1 items-center gap-2 text-left"
    >
      {text}
      <IoChevronForward className="h-4 w-4 shrink-0 text-content-muted" aria-hidden />
    </button>
  );
}

function Branch({ node, filter, onSelect }: { node: TreeNode; filter: Props["filter"]; onSelect: Props["onSelect"] }) {
  const children = filter ? node.children.filter((c) => filter.open.has(c.id) || filter.matches.has(c.id)) : node.children;
  const match = filter?.matches.has(node.id) ?? false;
  if (node.children.length === 0) {
    return (
      <li className="flex items-center py-1">
        <Line node={node} onSelect={onSelect} match={match} />
      </li>
    );
  }
  return (
    <li>
      <details open={filter ? filter.open.has(node.id) : undefined} className="group">
        <summary className="flex min-h-10 cursor-pointer list-none items-center gap-2 py-1 [&::-webkit-details-marker]:hidden">
          <IoChevronForward className="h-4 w-4 shrink-0 text-content-secondary transition-transform group-open:rotate-90" aria-hidden />
          <Line node={node} onSelect={onSelect} match={match} />
        </summary>
        <ul className="ml-2 border-l pl-3">
          {children.map((c) => (
            <Branch key={c.id} node={c} filter={filter} onSelect={onSelect} />
          ))}
        </ul>
      </details>
    </li>
  );
}

export function AccessTreeList({ root, filter, onSelect }: Props) {
  const top = filter ? root.children.filter((c) => filter.open.has(c.id) || filter.matches.has(c.id)) : root.children;
  if (top.length === 0) return <p className="py-6 text-center text-sm text-content-muted">{filter ? "Aucun résultat." : "Rien à afficher."}</p>;
  return (
    <ul className="flex flex-col">
      {top.map((c) => (
        <Branch key={c.id} node={c} filter={filter} onSelect={onSelect} />
      ))}
    </ul>
  );
}
