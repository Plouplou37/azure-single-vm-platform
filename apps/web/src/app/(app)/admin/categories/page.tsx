import { getMe } from "@/entities/user/server";
import { DocumentCategoriesPanel } from "@/features/admin";

export default async function AdminCategoriesPage() {
  const me = await getMe();
  return <DocumentCategoriesPanel readOnly={!me?.isAdmin} />;
}
