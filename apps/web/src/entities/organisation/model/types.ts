export type OrganisationType = "cgp" | "management_company";

export const ORGANISATION_TYPE_LABEL: Record<OrganisationType, string> = {
  cgp: "Cabinet de CGP",
  management_company: "Société de gestion",
};

// As GET /api/admin/organisations returns it; members: its active accounts
export type Organisation = { id: number; name: string; type: OrganisationType; active: boolean; members: number };
