import { CreateRequestForm } from "@/features/create-request";
import { Card, PageHeader } from "@/shared/ui";

export function NewRequestPage({ fundId }: { fundId?: number }) {
  return (
    <>
      <PageHeader title="Nouveau conseil" description="Enregistrez-le en brouillon à tout moment ; le gérant le reçoit à l'envoi et vous répond dans sa discussion." />
      <Card rail className="max-w-4xl">
        <CreateRequestForm fundId={fundId} />
      </Card>
    </>
  );
}
