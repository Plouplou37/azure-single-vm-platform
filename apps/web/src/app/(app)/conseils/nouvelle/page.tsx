import { NewRequestPage } from "@/views/requests";

// /conseils/nouvelle?fonds=12 : the fund chosen in advance (from the fund page, later)
export default async function NewRequest({ searchParams }: { searchParams: Promise<{ fonds?: string }> }) {
  const { fonds } = await searchParams;
  const fundId = Number(fonds);
  return <NewRequestPage fundId={Number.isSafeInteger(fundId) && fundId > 0 ? fundId : undefined} />;
}
