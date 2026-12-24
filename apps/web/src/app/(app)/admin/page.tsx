import { getMe } from "@/entities/user/server";
import { AccessMap } from "@/widgets/access-map";

// The administration's home: the map of access, with every sheet in its column. Administrators
// manage from it; auditors read it (the layout lets only them in, and the API checks it again).
export default async function AdminPage() {
  const me = await getMe();
  return <AccessMap readOnly={!me?.isAdmin} meId={me?.id ?? 0} />;
}
