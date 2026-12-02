"use client";
// The official documents tab: on very large screens a click shows the document in the preview
// panel on the right (FundShell), and its row stays marked; below, in a dialog of its own.
import { useFundPreview, useWideScreen } from "@/widgets/fund-preview";
import { FundOfficialDocuments } from "@/widgets/fund-official-documents";

export function FundOfficialTab({ fundId }: { fundId: number }) {
  const { select, selected } = useFundPreview();
  const wide = useWideScreen();
  return (
    <FundOfficialDocuments
      fundId={fundId}
      onOpen={wide ? (document, category, shareClass) => select({ kind: "official", document, category, shareClass }) : undefined}
      selectedId={wide && selected?.kind === "official" ? selected.document.id : null}
    />
  );
}
