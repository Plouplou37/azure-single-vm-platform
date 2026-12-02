import { notFound } from "next/navigation";
import { getFund } from "@/entities/fund/server";
import { FundOfficialDocumentsTab } from "@/views/funds";

export default async function FundOfficialDocumentsPage({ params }: { params: Promise<{ id: string }> }) {
  const fund = await getFund((await params).id);
  if (!fund) notFound();
  return <FundOfficialDocumentsTab fund={fund} />;
}
