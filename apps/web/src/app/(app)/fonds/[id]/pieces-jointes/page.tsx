import { notFound } from "next/navigation";
import { getFund } from "@/entities/fund/server";
import { FundAttachmentsTab } from "@/views/funds";

export default async function FundAttachmentsPage({ params }: { params: Promise<{ id: string }> }) {
  const fund = await getFund((await params).id);
  if (!fund) notFound();
  return <FundAttachmentsTab fund={fund} />;
}
