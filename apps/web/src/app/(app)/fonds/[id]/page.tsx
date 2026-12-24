import { notFound } from "next/navigation";
import { getFund } from "@/entities/fund/server";
import { getMe } from "@/entities/user/server";
import { FundOverview } from "@/views/funds";

export default async function FundOverviewPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const [fund, me] = await Promise.all([getFund(id), getMe()]);
  if (!fund || !me) notFound();
  return <FundOverview fund={fund} user={me} />;
}
