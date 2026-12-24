import { getMe } from "@/entities/user/server";
import { RequestDetailPage } from "@/views/requests";

export default async function RequestPage({ params }: { params: Promise<{ id: string }> }) {
  const [{ id }, me] = await Promise.all([params, getMe()]);
  return <RequestDetailPage id={id} meId={me?.id ?? 0} />;
}
