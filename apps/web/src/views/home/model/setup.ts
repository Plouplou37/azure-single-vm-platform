// What an administrator still has to set up (GET /api/admin/setup)
type Side = "adviser" | "manager";

export type SetupChecks = {
  // A range of funds (« gamme »): no management company linked to manage it, no lead manager among
  // those following it on the manager side, organisations linked to it where nobody follows it
  ranges: { id: number; name: string; noManager: boolean; noLead: boolean; unfollowed: { id: number; name: string; side: Side }[] }[];
  fundsWithoutRange: { id: number; name: string }[]; // seen by nobody but the administrators
  accounts: { id: number; email: string; name: string; organisation: string | null; invitedAt: string; linkExpired: boolean }[]; // not activated yet
};

export const setupCount = (s: SetupChecks) => s.ranges.length + s.fundsWithoutRange.length + s.accounts.length;
