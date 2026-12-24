import { notFound } from "next/navigation";
import type { ReactNode } from "react";
import { onlyFund, type MyFund } from "@/entities/fund";
import { getFund } from "@/entities/fund/server";
import { apiGet } from "@/shared/api/server";
import { FundShell } from "@/views/funds";

// A fund the visitor cannot see answers like one that does not exist (the API records the attempt).
// Someone who follows only this fund has no list to go back to: « Fonds » opens this page.
export default async function FundLayout({ params, children }: { params: Promise<{ id: string }>; children: ReactNode }) {
  const { id } = await params;
  const [fund, funds] = await Promise.all([getFund(id), apiGet<MyFund[]>("/funds")]);
  if (!fund) notFound();
  return (
    <FundShell fund={fund} backToList={!onlyFund(funds)}>
      {children}
    </FundShell>
  );
}
