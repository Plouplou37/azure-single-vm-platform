// Public API of the user entity (browser and server). Server-only helpers: @/entities/user/server.
export {
  ACCOUNT_STATUS,
  displayName,
  ROLE_HELP,
  ROLE_LABEL,
  roleBadge,
  type AccountRole,
  type AccountStatus,
  type User,
} from "./model/types";
export { ActivationLink, type ActivationLinkResult } from "./ui/ActivationLink";
export { RoleBadge } from "./ui/RoleBadge";
