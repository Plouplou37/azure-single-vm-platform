// Administration: the sheets of each thing it manages (an account, an organisation, a range of
// funds, a fund), what it creates, the list of accounts, the document categories, the users'
// feedback and the audit trail. The map of access (widgets/access-map) brings the sheets together. The API checks the
// administrator rights on every request; these only display.
export { AccountSheet } from "./ui/AccountSheet";
export { AccountsPanel } from "./ui/AccountsPanel";
export { AuditPanel } from "./ui/AuditPanel";
export { CreateDialog, type CreateRequest } from "./ui/CreateDialog";
export { deleteRangeAction, DeleteRangeDialog, type RangeToDelete } from "./ui/DeleteRangeDialog";
export { DocumentCategoriesPanel } from "./ui/DocumentCategoriesPanel";
export { FeedbackPanel } from "./ui/FeedbackPanel";
export { FundSheet } from "./ui/FundSheet";
export { OrganisationSheet } from "./ui/OrganisationSheet";
export { RangeSheet } from "./ui/RangeSheet";
export type { Account, Created, OrganisationRef } from "./model/types";
