import { notFound, redirect } from "next/navigation";
import { getMe } from "@/entities/user/server";
import { EditPublicationPage } from "@/views/publications";

// A draft being changed, by its author (the API checks it again)
export default async function EditPublication({ params }: { params: Promise<{ id: string }> }) {
  const [{ id }, me] = await Promise.all([params, getMe()]);
  if (!me?.canPublish) redirect("/publications");
  const publicationId = Number(id);
  if (!Number.isSafeInteger(publicationId) || publicationId <= 0) notFound();
  return <EditPublicationPage id={publicationId} />;
}
