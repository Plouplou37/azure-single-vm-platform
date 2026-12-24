// What an administrator still has to set up for the platform to work for everyone (their home
// page): a range of funds without a management company, or without a lead manager; an organisation
// linked to a range that none of its people follow; a fund in no range; an account not activated
// yet. Only what is active counts: a range whose funds are all deactivated, a deactivated
// organisation or account is not something left to set up.
import type { Side } from "./access.ts";

export type NamedRow = { id: number; name: string };
export type UnfollowedRow = { range_id: number; range_name: string; organisation_id: number; organisation_name: string; side: Side };
export type RangeCheck = {
  id: number;
  name: string;
  noManager: boolean; // no active management company linked to manage it
  noLead: boolean; // people follow it on the manager side, none of them is a lead manager
  unfollowed: { id: number; name: string; side: Side }[]; // organisations linked to it where nobody follows it
};

// One entry per range with something to set up, by name
export function rangeChecks(noManager: NamedRow[], noLead: NamedRow[], unfollowed: UnfollowedRow[]): RangeCheck[] {
  const ranges = new Map<number, RangeCheck>();
  const entry = (id: number, name: string) => {
    const found = ranges.get(id);
    if (found) return found;
    const range: RangeCheck = { id, name, noManager: false, noLead: false, unfollowed: [] };
    ranges.set(id, range);
    return range;
  };
  for (const r of noManager) entry(Number(r.id), r.name).noManager = true;
  for (const r of noLead) entry(Number(r.id), r.name).noLead = true;
  for (const l of unfollowed) {
    entry(Number(l.range_id), l.range_name).unfollowed.push({ id: Number(l.organisation_id), name: l.organisation_name, side: l.side });
  }
  return [...ranges.values()].sort((a, b) => a.name.localeCompare(b.name, "fr"));
}
