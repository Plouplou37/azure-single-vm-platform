// The map of access as a tree, for the administration's graph. Pure functions, tested on their own.
// Two readings of the same data (docs/roles-and-rights.md):
// - by range:        ranges of funds (« gammes ») → their funds, and the organisations linked to
//                    them (managing, advising) → who follows them
// - by organisation: organisations → people → the ranges they follow (someone with none is marked)
// Access is given per range and opens every fund of it (docs/roles-and-rights.md).
// Then which branches are open, what a search opens, and where each visible node sits.
import { hierarchy, tree as d3tree } from "d3-hierarchy";

export type Side = "adviser" | "manager";

export type MapOrganisation = { id: number; name: string; type: string; active: boolean };
export type MapUser = {
  id: number;
  name: string;
  email: string;
  organisationId: number | null;
  active: boolean;
  isAdmin: boolean;
  isAuditor: boolean;
};
// A fund of a range; isins: of its share classes (to find it by one)
export type MapFund = { id: number; name: string; active: boolean; isins: string[] };
// A range of funds: deactivated when all its funds are, empty when it has none
export type MapRange = { id: number; name: string; funds: MapFund[] };
// An organisation linked to a range: managing it (one only) or advising it
export type MapLink = { rangeId: number; organisationId: number; side: Side };
// Someone following a range (in force, or starting later); lead: one of its lead managers
export type MapAccess = { accessId: number; rangeId: number; userId: number; side: Side; lead: boolean };
export type MapData = { today: string; organisations: MapOrganisation[]; users: MapUser[]; ranges: MapRange[]; links: MapLink[]; accesses: MapAccess[] };

export type Mode = "funds" | "organisations";
export type NodeKind = "root" | "range" | "fund" | "organisation" | "person";

export type Flags = {
  inactive?: boolean; // account, fund, range (all its funds) or organisation deactivated
  empty?: boolean; // a range with no fund
  lead?: boolean; // one of the range's lead managers
  noFund?: boolean; // a user who follows no range
  unlinked?: boolean; // following a range outside the organisations linked to it (given before the links): to sort out
};

export type TreeNode = {
  id: string; // unique: the path from the root ("f5", "f5/o3", "f5/o3/u9")
  kind: NodeKind;
  label: string;
  detail: string; // the second line: side, number of people, e-mail…
  count?: number; // for a range, an organisation or the root: how many under it
  rangeId?: number;
  fundId?: number;
  userId?: number;
  organisationId?: number | null;
  side?: Side; // on the edge leading to this node
  access?: MapAccess; // the following this node stands for (a person under a range, a range under a person)
  flags: Flags;
  children: TreeNode[];
};

// The side of an organisation on a range, and of a person
export const LINK_LABEL: Record<Side, string> = { manager: "gestion", adviser: "conseil" };
const PERSON_LABEL: Record<Side, string> = { manager: "gérant", adviser: "conseiller" };

const personName = (u: Pick<MapUser, "name" | "email">) => u.name || u.email;
const byLabel = (a: TreeNode, b: TreeNode) => a.label.localeCompare(b.label, "fr");
const people = (n: number) => `${n} personne${n > 1 ? "s" : ""}`;
const NO_ORGANISATION = "Sans organisation";
const UNLINKED = "Hors organisation reliée";

// "gérant principal", "gérant", "conseiller"
export const followText = (a: Pick<MapAccess, "side" | "lead">) => (a.side === "manager" && a.lead ? "gérant principal" : PERSON_LABEL[a.side]);

// A range is deactivated when it has funds and none is active; with none, it is empty (not deactivated)
const rangeFlags = (range: MapRange): Flags =>
  range.funds.length === 0 ? { empty: true } : { inactive: !range.funds.some((f) => f.active) };

export function buildTree(data: MapData, mode: Mode): TreeNode {
  const users = new Map(data.users.map((u) => [u.id, u]));
  const organisations = new Map(data.organisations.map((o) => [o.id, o]));
  const ranges = new Map(data.ranges.map((f) => [f.id, f]));
  return mode === "funds" ? byRange(data, users, organisations) : byOrganisation(data, organisations, ranges);
}

function personUnderRange(parentId: string, a: MapAccess, user: MapUser, flags: Flags = {}): TreeNode {
  return {
    id: `${parentId}/u${user.id}`,
    kind: "person",
    label: personName(user),
    detail: followText(a),
    userId: user.id,
    rangeId: a.rangeId,
    organisationId: user.organisationId,
    side: a.side,
    access: a,
    flags: { inactive: !user.active, lead: a.side === "manager" && a.lead, ...flags },
    children: [],
  };
}

function byRange(data: MapData, users: Map<number, MapUser>, organisations: Map<number, MapOrganisation>): TreeNode {
  const fundNodes = data.ranges.map((fund): TreeNode => {
    const rangeId = `f${fund.id}`;
    const links = data.links.filter((l) => l.rangeId === fund.id);
    const accesses = data.accesses.filter((a) => a.rangeId === fund.id && users.has(a.userId));
    const matches = (a: MapAccess, l: MapLink) => users.get(a.userId)!.organisationId === l.organisationId && a.side === l.side;

    const orgNodes = links
      .map((l): TreeNode => {
        const org = organisations.get(l.organisationId);
        const orgNodeId = `${rangeId}/o${l.organisationId}`;
        const following = accesses.filter((a) => matches(a, l));
        return {
          id: orgNodeId,
          kind: "organisation",
          label: org?.name ?? "—",
          detail: `${LINK_LABEL[l.side]} · ${people(following.length)}`,
          count: following.length,
          rangeId: fund.id,
          organisationId: l.organisationId,
          side: l.side,
          flags: { inactive: org ? !org.active : false },
          children: following.map((a) => personUnderRange(orgNodeId, a, users.get(a.userId)!)).sort(byLabel),
        };
      })
      // The organisation managing the range first, then those advising it
      .sort((a, b) => (a.side === b.side ? byLabel(a, b) : a.side === "manager" ? -1 : 1));

    // People following the range outside its linked organisations: accesses from before the links
    const others = accesses.filter((a) => !links.some((l) => matches(a, l)));
    if (others.length > 0) {
      const id = `${rangeId}/o0`;
      orgNodes.push({
        id,
        kind: "organisation",
        label: UNLINKED,
        detail: `à régulariser · ${people(others.length)}`,
        count: others.length,
        rangeId: fund.id,
        organisationId: null,
        flags: { unlinked: true },
        children: others.map((a) => personUnderRange(id, a, users.get(a.userId)!, { unlinked: true })).sort(byLabel),
      });
    }

    // Its funds, above its organisations; each opens its own sheet
    const own = fund.funds
      .map(
        (f): TreeNode => ({
          id: `${rangeId}/d${f.id}`,
          kind: "fund",
          label: f.name,
          detail: f.isins.length ? f.isins.join(" · ") : "aucune part renseignée",
          rangeId: fund.id,
          fundId: f.id,
          flags: { inactive: !f.active },
          children: [],
        }),
      )
      .sort(byLabel);

    return {
      id: rangeId,
      kind: "range",
      label: fund.name,
      detail: `${fund.funds.length} fonds · ${links.length} organisation${links.length > 1 ? "s" : ""} · ${people(accesses.length)}`,
      count: accesses.length,
      rangeId: fund.id,
      flags: rangeFlags(fund),
      children: [...own, ...orgNodes],
    };
  });
  return {
    id: "root",
    kind: "root",
    label: "Gammes",
    detail: `${fundNodes.length} gamme${fundNodes.length > 1 ? "s" : ""}`,
    count: fundNodes.length,
    flags: {},
    children: fundNodes.sort(byLabel),
  };
}

function byOrganisation(data: MapData, organisations: Map<number, MapOrganisation>, ranges: Map<number, MapRange>): TreeNode {
  const orgIds: (number | null)[] = [...data.organisations.map((o) => o.id)];
  if (data.users.some((u) => u.organisationId === null)) orgIds.push(null);
  const orgNodes = orgIds.map((orgId): TreeNode => {
    const org = orgId === null ? null : organisations.get(orgId);
    const orgNodeId = `o${orgId ?? 0}`;
    const members = data.users.filter((u) => u.organisationId === orgId);
    const linked = orgId === null ? 0 : data.links.filter((l) => l.organisationId === orgId).length;
    return {
      id: orgNodeId,
      kind: "organisation",
      label: org?.name ?? NO_ORGANISATION,
      detail: orgId === null ? "administrateurs et auditeurs" : `${members.length} compte${members.length > 1 ? "s" : ""} · ${linked} gamme${linked > 1 ? "s" : ""}`,
      count: members.length,
      organisationId: orgId,
      flags: { inactive: org ? !org.active : false },
      children: members
        .map((user): TreeNode => {
          const personId = `${orgNodeId}/u${user.id}`;
          const accesses = data.accesses.filter((a) => a.userId === user.id && ranges.has(a.rangeId));
          const role = user.isAdmin ? "administrateur" : user.isAuditor ? "auditeur" : null;
          return {
            id: personId,
            kind: "person",
            label: personName(user),
            detail: role ?? (accesses.length ? `${accesses.length} gamme${accesses.length > 1 ? "s" : ""}` : "aucune gamme"),
            count: accesses.length,
            userId: user.id,
            organisationId: orgId,
            flags: { inactive: !user.active, noFund: accesses.length === 0 && !role },
            children: accesses
              .map((a): TreeNode => {
                const fund = ranges.get(a.rangeId)!;
                return {
                  id: `${personId}/f${fund.id}`,
                  kind: "range",
                  label: fund.name,
                  detail: followText(a),
                  rangeId: fund.id,
                  userId: user.id,
                  side: a.side,
                  access: a,
                  flags: { ...rangeFlags(fund), lead: a.side === "manager" && a.lead },
                  children: [],
                };
              })
              .sort(byLabel),
          };
        })
        .sort(byLabel),
    };
  });
  return {
    id: "root",
    kind: "root",
    label: "Organisations",
    detail: `${orgNodes.length} organisation${orgNodes.length > 1 ? "s" : ""}`,
    count: orgNodes.length,
    flags: {},
    children: orgNodes.sort((a, b) => (a.organisationId === null ? 1 : b.organisationId === null ? -1 : byLabel(a, b))),
  };
}

// --- Open branches

// Every node that has children: "open everything"
export function allBranches(root: TreeNode): Set<string> {
  const ids = new Set<string>();
  const walk = (n: TreeNode) => {
    if (n.children.length) ids.add(n.id);
    n.children.forEach(walk);
  };
  walk(root);
  return ids;
}

// The tree as shown: a closed branch keeps its node, not its children. The root is always open.
export function visibleTree(root: TreeNode, open: ReadonlySet<string>): TreeNode {
  const prune = (n: TreeNode): TreeNode => ({
    ...n,
    children: n.kind === "root" || open.has(n.id) ? n.children.map(prune) : [],
  });
  return prune(root);
}

// --- Search

const plain = (s: string) =>
  s
    .normalize("NFD")
    .replace(/\p{Diacritic}/gu, "")
    .toLowerCase();

// The nodes matching a search (name, e-mail, range, fund, ISIN of a share class…), and the branches
// to open to show them. A fund found under its range is that fund's node; where funds are not drawn
// (a range under a person), the range stands for them.
export function search(root: TreeNode, data: MapData, query: string): { matches: Set<string>; open: Set<string> } {
  const matches = new Set<string>();
  const open = new Set<string>();
  const q = plain(query.trim());
  if (q.length < 2) return { matches, open };
  const emails = new Map(data.users.map((u) => [u.id, u.email]));
  const fundText = new Map(data.ranges.map((r) => [r.id, r.funds.flatMap((f) => [f.name, ...f.isins]).join(" ")]));
  const walk = (n: TreeNode, path: string[]) => {
    const rangeFunds = n.kind === "range" && n.rangeId && !n.children.some((c) => c.kind === "fund") ? fundText.get(n.rangeId) : "";
    const text = [n.label, n.detail, n.kind === "person" && n.userId ? emails.get(n.userId) : "", rangeFunds]
      .filter(Boolean)
      .join(" ");
    if (n.kind !== "root" && plain(text).includes(q)) {
      matches.add(n.id);
      path.forEach((id) => open.add(id));
    }
    n.children.forEach((c) => walk(c, [...path, n.id]));
  };
  walk(root, []);
  return { matches, open };
}

// --- Positions, left to right

export const NODE_WIDTH = 236;
export const NODE_HEIGHT = 56;
const ROW = NODE_HEIGHT + 18; // vertical distance between two neighbours
const COLUMN = NODE_WIDTH + 70; // horizontal distance between two levels

export type Placed = { node: TreeNode; parentId: string | null; x: number; y: number; hasChildren: boolean };

// Where each visible node sits. hasChildren: whether it can open (from the full tree)
export function layout(shown: TreeNode, full: TreeNode): Placed[] {
  const branches = allBranches(full);
  const root = d3tree<TreeNode>().nodeSize([ROW, COLUMN])(hierarchy(shown, (n) => n.children));
  return root.descendants().map((d) => ({
    node: d.data,
    parentId: d.parent ? d.parent.data.id : null,
    x: d.y, // depth runs left to right
    y: d.x,
    hasChildren: branches.has(d.data.id),
  }));
}
