import { notFound } from "next/navigation";
import { getFund } from "@/entities/fund/server";
import { FundAdviceTab } from "@/views/funds";

export default async function FundAdvicePage({ params }: { params: Promise<{ id: string }> }) {
  const fund = await getFund((await params).id);
  if (!fund) notFound();
  return <FundAdviceTab fund={fund} />;
}
