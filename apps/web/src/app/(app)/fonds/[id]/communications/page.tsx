import { notFound } from "next/navigation";
import { getFund } from "@/entities/fund/server";
import { FundCommunicationsTab } from "@/views/funds";

export default async function FundCommunicationsPage({ params }: { params: Promise<{ id: string }> }) {
  const fund = await getFund((await params).id);
  if (!fund) notFound();
  return <FundCommunicationsTab fund={fund} />;
}
