"use client";
// One node of the map of access: a card in the site's style (the root, a range, a fund, an
// organisation, a person), with its marks (lead manager, no range, to sort out, empty, deactivated)
// and ⊕ / ⊖ when it has a branch to open or close.
import { Handle, Position, type Node, type NodeProps } from "@xyflow/react";
import type { ReactNode } from "react";
import {
  IoAddCircleOutline,
  IoBusinessOutline,
  IoFolderOpenOutline,
  IoGitNetworkOutline,
  IoPersonOutline,
  IoPieChartOutline,
  IoRemoveCircleOutline,
  IoStar,
} from "react-icons/io5";
import { NODE_HEIGHT, NODE_WIDTH, type NodeKind, type TreeNode } from "../model/tree";

export type MapNodeData = {
  node: TreeNode;
  open: boolean;
  hasChildren: boolean;
  selected: boolean;
  match: boolean;
  dimmed: boolean; // a search is going on and this node is not on the way to a result
};
export type MapFlowNode = Node<MapNodeData, "map">;

const ICONS: Record<NodeKind, ReactNode> = {
  root: <IoGitNetworkOutline className="h-4 w-4" aria-hidden />,
  range: <IoFolderOpenOutline className="h-4 w-4" aria-hidden />,
  fund: <IoPieChartOutline className="h-4 w-4" aria-hidden />,
  organisation: <IoBusinessOutline className="h-4 w-4" aria-hidden />,
  person: <IoPersonOutline className="h-4 w-4" aria-hidden />,
};

function Mark({ tone, children }: { tone: "info" | "warning" | "error" | "neutral"; children: ReactNode }) {
  const colours = {
    info: "bg-bleu-atlantis/10 text-bleu-atlantis",
    warning: "bg-theme-warning-bg text-theme-warning",
    error: "bg-theme-error-bg text-theme-error",
    neutral: "bg-surface-hover text-content-secondary",
  }[tone];
  return <span className={`rounded px-1 py-px text-[10px] font-medium leading-tight ${colours}`}>{children}</span>;
}

export function MapNode({ data }: NodeProps<MapFlowNode>) {
  const { node, open, hasChildren, selected, match, dimmed } = data;
  const f = node.flags;
  const root = node.kind === "root";
  const frame = root ? "border-transparent bg-[rgb(42_72_105)] text-white" : f.unlinked ? "border-dashed bg-surface" : "bg-surface";
  const ring = selected ? "ring-2 ring-bleu-atlantis" : match ? "ring-2 ring-theme-warning" : "";

  return (
    <div
      style={{ width: NODE_WIDTH, height: NODE_HEIGHT }}
      className={`relative flex items-center gap-2 rounded-lg border px-2.5 shadow-sm transition-opacity ${frame} ${ring} ${
        dimmed ? "opacity-40" : ""
      } ${f.inactive ? "opacity-60" : ""}`}
      title={`${node.label} — ${node.detail}`}
    >
      <Handle type="target" position={Position.Left} isConnectable={false} className="!h-1 !w-1 !min-w-0 !border-0 !bg-transparent" />
      <span className={`shrink-0 ${root ? "text-white" : "text-content-secondary"}`}>{ICONS[node.kind]}</span>
      <div className="min-w-0 flex-1">
        <p className="flex items-center gap-1 truncate text-[13px] font-medium leading-tight">
          <span className="truncate">{node.label}</span>
          {f.lead && <IoStar className="h-3 w-3 shrink-0 text-theme-warning" aria-label="Gérant principal" />}
        </p>
        <div className="mt-0.5 flex min-w-0 items-center gap-1">
          <span className={`truncate text-[11px] leading-tight ${root ? "text-white/80" : "text-content-secondary"}`}>{node.detail}</span>
        </div>
        {(f.noFund || f.unlinked || f.empty || f.inactive) && (
          <div className="mt-0.5 flex gap-1 overflow-hidden">
            {f.noFund && <Mark tone="error">aucune gamme</Mark>}
            {f.unlinked && <Mark tone="warning">à régulariser</Mark>}
            {f.empty && <Mark tone="neutral">vide</Mark>}
            {f.inactive && <Mark tone="neutral">désactivé</Mark>}
          </div>
        )}
      </div>
      {hasChildren && !root && (
        <span className="flex shrink-0 items-center gap-0.5 text-content-secondary" aria-label={open ? "Replier" : "Déplier"}>
          {node.count !== undefined && <span className="text-[11px] tabular-nums">{node.count}</span>}
          {open ? <IoRemoveCircleOutline className="h-5 w-5" aria-hidden /> : <IoAddCircleOutline className="h-5 w-5 text-bleu-atlantis" aria-hidden />}
        </span>
      )}
      <Handle type="source" position={Position.Right} isConnectable={false} className="!h-1 !w-1 !min-w-0 !border-0 !bg-transparent" />
    </div>
  );
}
