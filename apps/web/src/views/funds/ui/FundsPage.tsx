// The funds the user can see (administrators and auditors: all of them), each leading to its page,
// with its open conseils and its last activity. The header over the whole width, then the ranges in
// the column on the left, with the sheet of the one chosen (the user's role, its lead managers), and
// the funds on the right (FundList). A manager or an adviser who follows only one fund goes straight
// to its page.
import { redirect } from "next/navigation";
import { onlyFund, type MyFund } from "@/entities/fund";
import { apiGet } from "@/shared/api/server";
import { Alert, EmptyState, PageHeader } from "@/shared/ui";
import { FundList } from "./FundList";

export async function FundsPage() {
  const funds = await apiGet<MyFund[]>("/funds");
  const only = onlyFund(funds);
  if (only) redirect(`/fonds/${only.id}`);
  return (
    <>
      <PageHeader title="Fonds" description="Les fonds auxquels vous avez accès : leur fiche, leurs conseils, leurs documents et leurs communications." />
      {!funds ? (
        <Alert>Liste indisponible pour l'instant : réessayez dans un instant.</Alert>
      ) : funds.length === 0 ? (
        <EmptyState>Vous ne suivez aucun fonds pour l'instant.</EmptyState>
      ) : (
        <FundList funds={funds} />
      )}
    </>
  );
}
