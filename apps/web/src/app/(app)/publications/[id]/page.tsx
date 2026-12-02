import { PublicationDetailPage } from "@/views/publications";

export default async function Publication({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return <PublicationDetailPage id={id} />;
}
