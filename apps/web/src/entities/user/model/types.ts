// The signed-in user, as GET /api/me returns it
export type User = {
  id: number;
  email: string;
  name: string;
  isAdmin: boolean; // Administrateur: runs the platform, sees everything, no organisation
  isAuditor: boolean; // Auditeur: compliance, reads everything, changes nothing, no organisation
  organisationId: number | null; // always set for a user, never for an administrator or an auditor
  canPublish: boolean;
};

// How to call someone on screen: their name, or else their e-mail address
export const displayName = (user: Pick<User, "name" | "email">) => user.name || user.email;

// The three types of account (docs/roles-and-rights.md), as the forms offer them
export type AccountRole = "user" | "admin" | "auditor";
export const ROLE_LABEL: Record<AccountRole, string> = { user: "Utilisateur", admin: "Administrateur", auditor: "Auditeur" };
export const ROLE_HELP: Record<AccountRole, string> = {
  user: "Toujours dans une organisation. Voit les fonds qu'on lui ouvre, et y agit selon son côté (conseiller ou gérant).",
  admin: "Gère la plateforme : organisations, comptes, fonds et accès. Voit tout, sans appartenir à une organisation ni agir dans les fonds.",
  auditor: "La conformité (RCCI) : voit tout, ne modifie rien. Chacune de ses consultations est notée dans le journal d'audit.",
};

// The badge next to a name: the account's type; nothing for an ordinary user
export function roleBadge(user: Pick<User, "isAdmin" | "isAuditor">): string | null {
  if (user.isAdmin) return ROLE_LABEL.admin;
  if (user.isAuditor) return ROLE_LABEL.auditor;
  return null;
}

// Account statuses, as the account lists return them
export type AccountStatus = "active" | "pending" | "locked" | "deactivated";
export const ACCOUNT_STATUS: Record<AccountStatus, { label: string; tone: "success" | "warning" | "error" | "neutral" }> = {
  active: { label: "Actif", tone: "success" },
  pending: { label: "En attente d'activation", tone: "warning" },
  locked: { label: "Bloqué 15 min", tone: "error" },
  deactivated: { label: "Désactivé", tone: "neutral" },
};
