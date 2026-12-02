import type { User } from "@/entities/user";
import { ManagedPublications } from "@/widgets/publication-manage";

// Under the header (the tabs' layout), the filter in the column on the left and the list on the right
export function ManagePublicationsPage({ user }: { user: User }) {
  return <ManagedPublications showAuthor={user.isAdmin || user.isAuditor} />;
}
