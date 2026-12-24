import { PublicationForm } from "@/features/publication-editor";
import { Card, PageHeader } from "@/shared/ui";

// A new publication (correctsId: a correction of a published one), or a draft being changed (id)
export function NewPublicationPage({ correctsId }: { correctsId?: number }) {
  return (
    <>
      <PageHeader title={correctsId ? "Rectificatif" : "Nouvelle publication"} />
      <Card rail className="max-w-4xl">
        <PublicationForm correctsId={correctsId} />
      </Card>
    </>
  );
}

export function EditPublicationPage({ id }: { id: number }) {
  return (
    <>
      <PageHeader title="Modifier le brouillon" />
      <Card rail className="max-w-4xl">
        <PublicationForm publicationId={id} />
      </Card>
    </>
  );
}
