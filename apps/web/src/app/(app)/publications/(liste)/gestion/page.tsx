import { redirect } from "next/navigation";
import { getMe } from "@/entities/user/server";
import { ManagePublicationsPage, managesPublications } from "@/views/publications";

// Those allowed to publish, the administrators and the auditors (the API checks it again)
export default async function ManagePublications() {
  const me = await getMe();
  if (!me || !managesPublications(me)) redirect("/publications");
  return <ManagePublicationsPage user={me} />;
}
