// A person's side on a fund: adviser (writes requests) or manager (handles them). It is their
// organisation's: an organisation is linked to a range of funds (« gamme ») on the manager side
// (« en gestion », one only) or the adviser side (« en conseil »), and sees every fund of it.
// docs/roles-and-rights.md
export type Side = "adviser" | "manager";
export const SIDE_LABEL: Record<Side, string> = { adviser: "Conseiller", manager: "Gérant" };
export const LINK_LABEL: Record<Side, string> = { manager: "En gestion", adviser: "En conseil" };

// At most two lead managers per range (« gérants principaux »), among those following it on the manager side
export const MAX_LEADS = 2;

// Their level: reader (sees the fund and its requests) or contributor (writes too)
export type Level = "reader" | "contributor";
export const LEVEL_LABEL: Record<Level, string> = { contributor: "Contributeur", reader: "Lecture seule" };

export type Person = { id: number; name: string; email: string };
export type RangeRef = { id: number; name: string };

// A fund as a user sees it in the list: side and level null for an administrator or auditor who
// is not a member. leadManagers: two at most, shown while they follow it on the manager side.
export type MyFund = {
  id: number;
  name: string;
  active: boolean;
  range: RangeRef | null;
  side: Side | null;
  level: Level | null;
  leadManagers: Person[];
  openRequests: number;
  lastActivityAt: string | null;
};

// lead: one of the fund's lead managers
export type FundMember = { id: number; name: string; email: string; side: Side; level: Level; lead: boolean; organisation: string | null };
export type FundContact = { id: number; name: string; role: string | null; email: string | null; phone: string | null };

// A share class (A, I, S…): what identifies the fund outside the platform. Closed: active false.
export type ShareClass = { id: number; name: string; isin: string; bloombergTicker: string | null; currency: string; active: boolean };

// One fund's page (GET /api/funds/:id). A fund is known by its name: no code of its own.
export type FundDetail = {
  id: number;
  name: string;
  active: boolean;
  range: RangeRef | null;
  side: Side | null;
  level: Level | null;
  leadManagers: Person[];
  shareClasses: ShareClass[]; // open ones first
  members: FundMember[];
  contacts: FundContact[];
  activity: { openRequests: number; lastActivityAt: string | null; documents: number; officialDocuments: number; publications: number };
};

// The funds of each range, ranges and funds by name: to choose the funds of a conseil
export function fundsByRange<F extends Pick<MyFund, "id" | "name" | "range">>(funds: F[]): { range: RangeRef; funds: F[] }[] {
  const groups = new Map<number, { range: RangeRef; funds: F[] }>();
  for (const f of funds) {
    if (!f.range) continue;
    const group = groups.get(f.range.id) ?? { range: f.range, funds: [] };
    group.funds.push(f);
    groups.set(f.range.id, group);
  }
  return [...groups.values()]
    .map((g) => ({ ...g, funds: [...g.funds].sort((a, b) => a.name.localeCompare(b.name, "fr")) }))
    .sort((a, b) => a.range.name.localeCompare(b.range.name, "fr"));
}

// The « Fonds » page: the user's funds by range, ranges by name and funds by name in each, the funds
// without a range last (range null). Side, level and lead managers are the range's: the same for
// each of its funds (range_access is per range), so the first fund gives them.
export type RangeGroup = { range: RangeRef | null; funds: MyFund[]; side: Side | null; level: Level | null; leadManagers: Person[] };

export function groupByRange(funds: MyFund[]): RangeGroup[] {
  const groups = new Map<number | null, MyFund[]>();
  for (const f of funds) groups.set(f.range?.id ?? null, [...(groups.get(f.range?.id ?? null) ?? []), f]);
  return [...groups.values()]
    .map((list) => {
      const sorted = [...list].sort((a, b) => a.name.localeCompare(b.name, "fr"));
      const first = sorted[0]!;
      return { range: first.range, funds: sorted, side: first.side, level: first.level, leadManagers: first.leadManagers };
    })
    .sort((a, b) => (a.range === null ? 1 : b.range === null ? -1 : a.range.name.localeCompare(b.range.name, "fr")));
}

// A document of one of the fund's requests (GET /api/funds/:id/documents)
export type FundDocument = {
  id: number;
  name: string;
  contentType: string;
  size: number;
  createdAt: string;
  request: { id: number; subject: string };
  uploadedBy: Person;
};

export const personName = (p: Pick<Person, "name" | "email"> | null | undefined) => (p ? p.name || p.email : "—");

// "Part A" for a share class named "A"; a name that already says "Part …" is kept as it is
export const shareClassLabel = (s: Pick<ShareClass, "name">) => (/^part\b/i.test(s.name) ? s.name : `Part ${s.name}`);

// "Gérant", "Conseiller", or for someone who does not follow it (an administrator, an auditor), how they see it
export function roleText(fund: Pick<MyFund, "side">): string {
  return fund.side ? SIDE_LABEL[fund.side] : "Vue d'administration";
}

// The one fund a manager or an adviser follows, when they follow only one: « Fonds » opens it
// directly. Administrators and auditors (side null) always get the list.
export function onlyFund(funds: MyFund[] | null): MyFund | null {
  return funds?.length === 1 && funds[0].side !== null ? funds[0] : null;
}

// The management team first (its lead managers at its head), then the advisers
export function splitMembers(members: FundMember[]) {
  const managers = members.filter((m) => m.side === "manager").sort((a, b) => Number(b.lead) - Number(a.lead));
  return { managers, advisers: members.filter((m) => m.side === "adviser") };
}

// The advisers by organisation, organisations in alphabetical order
export function byOrganisation(members: FundMember[]): { organisation: string; members: FundMember[] }[] {
  const groups = new Map<string, FundMember[]>();
  for (const m of members) groups.set(m.organisation ?? "—", [...(groups.get(m.organisation ?? "—") ?? []), m]);
  return [...groups.entries()].sort(([a], [b]) => a.localeCompare(b, "fr")).map(([organisation, list]) => ({ organisation, members: list }));
}
