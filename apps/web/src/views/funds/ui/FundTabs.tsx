// The other tabs of a fund's page. Each one shows a list that already exists, set on this fund.
import { IoAdd } from "react-icons/io5";
import type { FundDetail } from "@/entities/fund";
import { ButtonLink, Card, Note } from "@/shared/ui";
import { FundDocuments } from "@/widgets/fund-documents";
import { PublicationFeed } from "@/widgets/publication-feed";
import { RequestList } from "@/widgets/request-list";
import { FundOfficialTab } from "./FundOfficialTab";

// Conseils: for now the fund's requests. The only component to replace when step 4 (Conseils)
// is merged.
export function FundAdviceTab({ fund }: { fund: FundDetail }) {
  const canAsk = fund.active && fund.side === "adviser" && fund.level === "contributor";
  return (
    <Card
      rail
      title="Conseils du fonds"
      action={
        canAsk && (
          <ButtonLink href={`/conseils/nouvelle?fonds=${fund.id}`} size="sm" icon={<IoAdd className="h-4 w-4" />}>
            Nouveau conseil
          </ButtonLink>
        )
      }
    >
      <RequestList fundId={fund.id} />
    </Card>
  );
}

// Documents officiels: the fund's prospectus, KID, reportings… by category (docs/roles-and-rights.md)
export function FundOfficialDocumentsTab({ fund }: { fund: FundDetail }) {
  return (
    <Card rail title="Documents officiels">
      <FundOfficialTab fundId={fund.id} />
    </Card>
  );
}

// Pièces jointes: the files attached to the fund's requests and their messages
export function FundAttachmentsTab({ fund }: { fund: FundDetail }) {
  return (
    <Card rail title="Pièces jointes des conseils">
      <Note>Les fichiers joints aux conseils et à leurs messages. Les documents officiels du fonds ont leur propre onglet.</Note>
      <FundDocuments fundId={fund.id} />
    </Card>
  );
}

// Communications: the publications targeted at this fund only
export function FundCommunicationsTab({ fund }: { fund: FundDetail }) {
  return (
    <Card rail title="Publications ciblées sur ce fonds">
      <PublicationFeed fundId={fund.id} />
    </Card>
  );
}
