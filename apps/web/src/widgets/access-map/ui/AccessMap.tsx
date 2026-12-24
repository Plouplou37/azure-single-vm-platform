"use client";
// The map of access, the administration's home: who can see which range of funds, as a graph,
// and everything the administrators manage from it. Two readings (by range: its funds, its
// organisations then who follows it; by organisation: its people then what they follow); a click opens or
// closes a branch and shows the node's sheet in the column on the left, with all its settings and
// actions (administrators; auditors read). A sheet may open another (a range's fund, a person's
// account...). "Nouveau" creates a range, a fund, an organisation or an account. The address says
// what is open (/admin?gamme=5, ?fonds=12, ?organisation=3, ?compte=9), so a link leads to it.
// Move by dragging, zoom with the wheel or the fingers; a search opens the way to what it finds.
// On a phone (below 768 px): the same tree as a list, the sheet in a dialog.
import "@xyflow/react/dist/style.css";
import "./react-flow.css";
import { Menu, MenuButton, MenuItem, MenuItems } from "@headlessui/react";
import { Background, Controls, Panel, ReactFlow, ReactFlowProvider, useReactFlow, type Edge } from "@xyflow/react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { IoAdd, IoArrowBack, IoChevronForward, IoSearchOutline } from "react-icons/io5";
import { CreateDialog, deleteRangeAction, DeleteRangeDialog, type Account, type Created, type CreateRequest, type RangeToDelete } from "@/features/admin";
import { api } from "@/shared/api";
import { errorMessage } from "@/shared/lib";
import { Alert, Button, buttonClass, ContextMenu, Dialog, FIELD_CLASS, Loading, type MenuAction } from "@/shared/ui";
import { allBranches, buildTree, layout, search, visibleTree, type MapData, type Mode, type TreeNode } from "../model/tree";
import { AccessDetail } from "./AccessDetail";
import { AccessTreeList } from "./AccessTreeList";
import { EntityPanel, type View } from "./EntityPanel";
import { MapNode, type MapFlowNode } from "./MapNode";

const NODE_TYPES = { map: MapNode };
const COLOURS = { manager: "#3ea0d9", adviser: "#7b8794", structure: "#c4ccd6" };

// Below 768 px the graph gives way to the list
function useSmallScreen(): boolean {
  const [small, setSmall] = useState(false);
  useEffect(() => {
    const query = window.matchMedia("(max-width: 767px)");
    const update = () => setSmall(query.matches);
    update();
    query.addEventListener("change", update);
    return () => query.removeEventListener("change", update);
  }, []);
  return small;
}

const find = (root: TreeNode, id: string): TreeNode | null => {
  if (root.id === id) return root;
  for (const c of root.children) {
    const found = find(c, id);
    if (found) return found;
  }
  return null;
};

function Legend() {
  const line = (colour: string, dashed = false) => (
    <svg width="28" height="8" aria-hidden className="shrink-0">
      <line x1="0" y1="4" x2="28" y2="4" stroke={colour} strokeWidth="2" strokeDasharray={dashed ? "5 3" : undefined} />
    </svg>
  );
  return (
    <div className="flex flex-wrap items-center gap-x-4 gap-y-1 rounded-md border bg-surface/90 px-3 py-1.5 text-xs text-content-secondary shadow-sm">
      <span className="inline-flex items-center gap-1.5">{line(COLOURS.manager)} Gestion</span>
      <span className="inline-flex items-center gap-1.5">{line(COLOURS.adviser)} Conseil</span>
      <span className="inline-flex items-center gap-1.5">{line(COLOURS.adviser, true)} À régulariser</span>
    </div>
  );
}

// GET /api/admin/access-map: the ranges, and the funds apart, each in its range
type ApiFund = { id: number; name: string; active: boolean; rangeId: number | null; isins: string[] };
type ApiMap = Omit<MapData, "ranges"> & { ranges: { id: number; name: string }[]; funds: ApiFund[] };

// Each range with its funds (their names, state and ISINs)
function mapData(api: ApiMap): MapData {
  const { funds, ...rest } = api;
  return {
    ...rest,
    ranges: api.ranges.map((r) => ({
      id: r.id,
      name: r.name,
      funds: funds.filter((f) => f.rangeId === r.id).map((f) => ({ id: f.id, name: f.name, active: f.active, isins: f.isins })),
    })),
  };
}

// The address of what is open: the entity of the sheet shown, or of the node selected
const PARAM: Record<View["kind"], string> = { range: "gamme", fund: "fonds", organisation: "organisation", account: "compte" };
function addressOf(view: View | null, node: TreeNode | null): string {
  if (view) return `?${PARAM[view.kind]}=${view.id}`;
  if (!node) return "";
  if (node.kind === "fund" && node.fundId) return `?fonds=${node.fundId}`;
  if (node.kind === "person" && !node.access && node.userId) return `?compte=${node.userId}`;
  if (node.kind === "organisation" && !node.rangeId && node.organisationId) return `?organisation=${node.organisationId}`;
  return node.rangeId ? `?gamme=${node.rangeId}` : "";
}

const CREATE: [NonNullable<CreateRequest>["kind"], string][] = [
  ["range", "Une gamme"],
  ["fund", "Un fonds"],
  ["organisation", "Une organisation"],
  ["account", "Un compte"],
];

function CreateMenu({ onCreate }: { onCreate: (request: CreateRequest) => void }) {
  return (
    <Menu as="div" className="relative">
      <MenuButton className={`${buttonClass({ size: "sm" })} gap-1`}>
        <IoAdd className="h-4 w-4" aria-hidden />
        Nouveau
      </MenuButton>
      <MenuItems
        anchor="bottom end"
        transition
        className="z-50 min-w-48 [--anchor-gap:0.375rem] overflow-hidden rounded-xl border bg-surface py-1 shadow-lg transition duration-150 ease-out focus:outline-none data-[closed]:scale-95 data-[closed]:opacity-0"
      >
        {CREATE.map(([kind, label]) => (
          <MenuItem key={kind}>
            <button
              type="button"
              onClick={() => onCreate({ kind })}
              className="flex w-full border-l-2 border-transparent px-4 py-2 text-left text-sm transition-colors data-[focus]:border-bleu-atlantis data-[focus]:text-bleu-atlantis"
            >
              {label}
            </button>
          </MenuItem>
        ))}
      </MenuItems>
    </Menu>
  );
}

function MapCanvas({ readOnly, meId }: { readOnly: boolean; meId: number }) {
  const [data, setData] = useState<MapData | null>(null);
  const [orphans, setOrphans] = useState<ApiFund[]>([]); // funds in no range (created before the ranges): to put in one
  const [accounts, setAccounts] = useState<Account[]>([]);
  const [error, setError] = useState("");
  const [mode, setMode] = useState<Mode>("funds");
  const [open, setOpen] = useState<Set<string>>(new Set());
  const [query, setQuery] = useState("");
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [view, setView] = useState<View | null>(null); // a sheet opened on its own, over the node's
  const [create, setCreate] = useState<CreateRequest>(null);
  const [context, setContext] = useState<{ x: number; y: number; node: TreeNode } | null>(null); // a right click on a range
  const [deleting, setDeleting] = useState<RangeToDelete>(null);
  const closeContext = useCallback(() => setContext(null), []);
  const small = useSmallScreen();
  const { fitView } = useReactFlow();
  const linked = useRef(false); // the address was read

  const load = useCallback(async () => {
    const [map, users] = await Promise.all([api<ApiMap>("/admin/access-map"), api<Account[]>("/admin/users")]);
    if (map.ok) {
      setData(mapData(map.data));
      setOrphans(map.data.funds.filter((f) => f.rangeId === null));
    } else setError(errorMessage(map.error));
    if (users.ok) setAccounts(users.data);
  }, []);
  useEffect(() => void load(), [load]);

  // Once loaded, what the address names opens: a range, an organisation, an account, a fund
  useEffect(() => {
    if (!data || linked.current) return;
    linked.current = true;
    const q = new URLSearchParams(window.location.search);
    const id = (key: string) => Number(q.get(key)) || null;
    const range = id("gamme");
    const organisation = id("organisation");
    const account = id("compte");
    const fund = id("fonds");
    if (range) {
      setSelectedId(`f${range}`);
      setOpen(new Set([`f${range}`]));
    } else if (organisation) {
      setMode("organisations");
      setSelectedId(`o${organisation}`);
      setOpen(new Set([`o${organisation}`]));
    } else if (account) {
      const org = data.users.find((u) => u.id === account)?.organisationId ?? 0;
      setMode("organisations");
      setSelectedId(`o${org}/u${account}`);
      setOpen(new Set([`o${org}`]));
    } else if (fund) {
      // Its node, in its range opened; a fund in no range: its sheet on its own
      const range = data.ranges.find((r) => r.funds.some((f) => f.id === fund));
      if (range) {
        setSelectedId(`f${range.id}/d${fund}`);
        setOpen(new Set([`f${range.id}`]));
      } else setView({ kind: "fund", id: fund });
    }
  }, [data]);

  const full = useMemo(() => (data ? buildTree(data, mode) : null), [data, mode]);
  const found = useMemo(() => (full && data && query.trim().length >= 2 ? search(full, data, query) : null), [full, data, query]);
  const shownOpen = useMemo(() => new Set([...open, ...(found?.open ?? [])]), [open, found]);
  const placed = useMemo(() => (full ? layout(visibleTree(full, shownOpen), full) : []), [full, shownOpen]);
  const selected = full && selectedId ? find(full, selectedId) : null;

  const toggle = useCallback((id: string) => {
    setOpen((current) => {
      const next = new Set(current);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }, []);

  const pick = useCallback(
    (node: TreeNode, hasChildren: boolean) => {
      if (hasChildren && node.kind !== "root") toggle(node.id);
      if (node.kind !== "root") {
        setSelectedId(node.id);
        setView(null);
      }
    },
    [toggle],
  );

  // The address follows what is open
  useEffect(() => {
    if (!linked.current) return;
    const address = addressOf(view, selected);
    if (address !== window.location.search) window.history.replaceState(null, "", `${window.location.pathname}${address}`);
  }, [view, selected]);

  const nodes: MapFlowNode[] = placed.map((p) => ({
    id: p.node.id,
    type: "map",
    position: { x: p.x, y: p.y },
    draggable: false,
    connectable: false,
    data: {
      node: p.node,
      open: shownOpen.has(p.node.id),
      hasChildren: p.hasChildren,
      selected: p.node.id === selectedId,
      match: found?.matches.has(p.node.id) ?? false,
      dimmed: found !== null && !found.matches.has(p.node.id) && !found.open.has(p.node.id) && p.node.kind !== "root",
    },
  }));
  const edges: Edge[] = placed
    .filter((p) => p.parentId)
    .map((p) => {
      const side = p.node.side;
      const access = p.node.kind === "person" || (p.node.kind === "range" && p.node.access);
      const colour = side && (access || p.node.kind === "organisation") ? COLOURS[side] : COLOURS.structure;
      return {
        id: `${p.parentId}->${p.node.id}`,
        source: p.parentId!,
        target: p.node.id,
        type: "smoothstep",
        style: { stroke: colour, strokeWidth: access ? 2 : 1.5, strokeDasharray: p.node.flags.unlinked ? "6 4" : undefined },
      };
    });

  // The whole map comes into view whenever its shape changes, with a margin around it (a plain
  // number would be pixels)
  useEffect(() => {
    if (small || placed.length === 0) return;
    const frame = requestAnimationFrame(() => void fitView({ padding: "7%", duration: 300, maxZoom: 1 }));
    return () => cancelAnimationFrame(frame);
  }, [placed.length, mode, small, fitView]);

  if (!data || !full) return error ? <Alert>{error}</Alert> : <Loading />;

  const switchMode = (next: Mode) => {
    setMode(next);
    setOpen(new Set());
    setSelectedId(null);
    setView(null);
  };

  const reload = () => void load();

  // What was shown is gone (a range deleted): the column empties
  const closed = () => {
    setSelectedId(null);
    setView(null);
  };

  // A right click on a range: open it, add a fund to it, delete it (empty only)
  const contextActions = (node: TreeNode): MenuAction[] => {
    const range = data.ranges.find((r) => r.id === node.rangeId);
    if (!range) return [];
    return [
      { label: "Ouvrir la fiche", onClick: () => pick(node, false) },
      ...(readOnly
        ? []
        : [
            { label: "Ajouter un fonds", onClick: () => setCreate({ kind: "fund", rangeId: range.id }) },
            deleteRangeAction(range.funds.length, () => setDeleting({ id: range.id, name: range.name })),
          ]),
    ];
  };

  // What was just created opens: a range on the map, anything else in the column
  function created(c: Created) {
    reload();
    if (c.kind === "range") {
      if (mode !== "funds") switchMode("funds");
      setSelectedId(`f${c.id}`);
      setOpen((current) => new Set([...current, `f${c.id}`]));
      setView(null);
    } else setView({ kind: c.kind, id: c.id });
  }

  const detail = view ? (
    <div className="flex flex-col gap-4">
      <button type="button" onClick={() => setView(null)} className="text-link inline-flex items-center gap-1 self-start text-sm">
        <IoArrowBack className="h-4 w-4" aria-hidden />
        {selected ? selected.label : "Fermer"}
      </button>
      <EntityPanel
        view={view}
        data={data}
        accounts={accounts}
        meId={meId}
        readOnly={readOnly}
        onChanged={reload}
        onOpen={setView}
        onCreate={setCreate}
        onClosed={closed}
      />
    </div>
  ) : selected ? (
    <AccessDetail
      key={selected.id}
      node={selected}
      data={data}
      accounts={accounts}
      meId={meId}
      readOnly={readOnly}
      onChanged={reload}
      onOpen={setView}
      onCreate={setCreate}
      onClosed={closed}
    />
  ) : null;

  // Nothing open: what is left to sort out, the funds in no range
  const idle =
    orphans.length > 0 ? (
      <div className="flex flex-col gap-2">
        <h3 className="eyebrow">Fonds sans gamme</h3>
        <ul className="-my-1 flex flex-col divide-y divide-border/60">
          {orphans.map((f) => (
            <li key={f.id}>
              <button
                type="button"
                onClick={() => setView({ kind: "fund", id: f.id })}
                className="flex w-full items-center justify-between gap-2 py-2 text-left text-sm font-medium hover:text-bleu-atlantis"
              >
                <span className="truncate">{f.name}</span>
                <IoChevronForward className="h-4 w-4 shrink-0 text-content-muted" aria-hidden />
              </button>
            </li>
          ))}
        </ul>
      </div>
    ) : (
      <p className="text-sm text-content-muted">
        Cliquez sur une gamme, un fonds, une organisation ou une personne pour ouvrir sa fiche. Un clic sur une branche la déplie ou la replie.
      </p>
    );

  return (
    // From lg up the map fills the height left under the tabs: nothing scrolls but the sheet's column
    <div className="flex flex-col gap-3 lg:min-h-0 lg:flex-1">
      {/* Toolbar: the reading, the search, open / close everything */}
      <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
        <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
          <div role="group" aria-label="Lecture" className="inline-flex self-start rounded-md border p-0.5">
            {(
              [
                ["funds", "Par gamme"],
                ["organisations", "Par organisation"],
              ] as [Mode, string][]
            ).map(([value, label]) => (
              <button
                key={value}
                type="button"
                aria-pressed={mode === value}
                onClick={() => switchMode(value)}
                className={`rounded px-3 py-1.5 text-sm transition-colors ${mode === value ? "bg-bleu-atlantis text-white" : "hover:bg-surface-hover"}`}
              >
                {label}
              </button>
            ))}
          </div>
          <label className="relative sm:w-72">
            <span className="sr-only">Rechercher un nom, un e-mail, une gamme, un fonds ou un ISIN</span>
            <IoSearchOutline className="pointer-events-none absolute left-2.5 top-1/2 h-4 w-4 -translate-y-1/2 text-content-muted" aria-hidden />
            <input
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Nom, e-mail, gamme, fonds, ISIN…"
              className={`${FIELD_CLASS} pl-8`}
            />
          </label>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {!small && (
            <>
              <Button size="sm" variant="outlined" onClick={() => setOpen(allBranches(full))}>
                Tout déplier
              </Button>
              <Button size="sm" variant="outlined" onClick={() => setOpen(new Set())}>
                Tout replier
              </Button>
            </>
          )}
          {!readOnly && <CreateMenu onCreate={setCreate} />}
        </div>
      </div>
      {found && <p className="text-xs text-content-secondary">{found.matches.size ? `${found.matches.size} résultat(s), surligné(s) en orange.` : "Aucun résultat."}</p>}

      {small ? (
        <>
          {orphans.length > 0 && idle}
          <AccessTreeList
            root={full}
            filter={found}
            onSelect={(n) => {
              setSelectedId(n.id);
              setView(null);
            }}
          />
          <Dialog
            open={detail !== null}
            onClose={() => {
              setSelectedId(null);
              setView(null);
            }}
            title="Fiche"
          >
            {detail}
          </Dialog>
        </>
      ) : (
        // From lg up: the sheet on the left, narrow, scrolling on its own; the graph takes all the
        // rest of the width (the page itself spans the whole screen) and all the height left
        <div className="flex flex-col gap-4 lg:min-h-0 lg:flex-1 lg:flex-row">
          <div className="relative order-1 h-[calc(100dvh-17rem)] min-h-[480px] min-w-0 flex-1 overflow-hidden rounded-lg border bg-surface lg:order-2 lg:h-auto lg:min-h-0">
            <ReactFlow<MapFlowNode, Edge>
              nodes={nodes}
              edges={edges}
              nodeTypes={NODE_TYPES}
              onNodeClick={(_, n) => pick(n.data.node, n.data.hasChildren)}
              onNodeContextMenu={(event, n) => {
                const node = n.data.node;
                if (node.kind !== "range" || node.access) return; // a range of the « by range » reading only
                event.preventDefault();
                setContext({ x: event.clientX, y: event.clientY, node });
              }}
              onPaneClick={closeContext}
              onMoveStart={closeContext}
              nodesDraggable={false}
              nodesConnectable={false}
              minZoom={0.15}
              maxZoom={1.6}
              fitView
              forceColorMode="light" // the site is light only; React Flow would otherwise follow the computer's mode
            >
              <Background gap={20} size={1} />
              <Controls showInteractive={false} position="bottom-right" />
              <Panel position="bottom-left">
                <Legend />
              </Panel>
            </ReactFlow>
          </div>
          <aside
            className="order-2 flex w-full flex-col gap-3 rounded-lg border bg-surface p-4 shadow-sm lg:order-1 lg:w-96 lg:shrink-0 lg:overflow-y-auto lg:overscroll-contain"
            aria-label="Fiche"
          >
            {detail ?? idle}
          </aside>
        </div>
      )}

      {context && <ContextMenu at={context} actions={contextActions(context.node)} onClose={closeContext} />}
      <DeleteRangeDialog
        range={deleting}
        onClose={() => setDeleting(null)}
        onDeleted={(id) => {
          reload();
          if (selected?.rangeId === id || (view?.kind === "range" && view.id === id)) closed();
        }}
      />
      <CreateDialog
        request={create}
        ranges={data.ranges.map((r) => ({ id: r.id, name: r.name }))}
        organisations={data.organisations}
        onClose={() => setCreate(null)}
        onCreated={created}
      />
    </div>
  );
}

export function AccessMap({ readOnly, meId }: { readOnly: boolean; meId: number }) {
  return (
    <ReactFlowProvider>
      <MapCanvas readOnly={readOnly} meId={meId} />
    </ReactFlowProvider>
  );
}
