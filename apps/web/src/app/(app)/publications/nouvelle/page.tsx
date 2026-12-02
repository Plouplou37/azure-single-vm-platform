import { redirect } from "next/navigation";
import { getMe } from "@/entities/user/server";
import { NewPublicationPage } from "@/views/publications";

// /publications/nouvelle?rectifie=12 : a correction of publication 12.
// Those allowed to publish only (the API checks it again).
export default async function NewPublication({ searchParams }: { searchParams: Promise<{ rectifie?: string }> }) {
  const [{ rectifie }, me] = await Promise.all([searchParams, getMe()]);
  if (!me?.canPublish) redirect("/publications");
  const correctsId = Number(rectifie);
  return <NewPublicationPage correctsId={Number.isSafeInteger(correctsId) && correctsId > 0 ? correctsId : undefined} />;
}
