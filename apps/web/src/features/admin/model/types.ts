import type { AccountStatus } from "@/entities/user";

// An account, as GET /api/admin/users returns it
export type Account = {
  id: number;
  email: string;
  name: string;
  isAdmin: boolean;
  isAuditor: boolean;
  canPublish: boolean; // may write publications (administrators too, ticked by another administrator)
  organisationId: number | null;
  status: AccountStatus;
  createdAt: string;
  lastLoginAt: string | null;
};

// An organisation as the sheets need it
export type OrganisationRef = { id: number; name: string; type: string; active: boolean };

// What can be created from the administration, and what was: the sheet to open next
export type Created = { kind: "range" | "fund" | "organisation" | "account"; id: number };

// A user is always in an organisation; an administrator or an auditor in none
export const isUser = (a: Pick<Account, "isAdmin" | "isAuditor">) => !a.isAdmin && !a.isAuditor;
