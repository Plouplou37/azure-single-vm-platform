import { AddTool, BigAction, MarginTools, PageHeader } from "@/shared/ui";
import { RequestList } from "@/widgets/request-list";

// The header over the whole width, then the filters in the column on the left and the list on the
// right. « Nouveau conseil » at the top right, as on the home page (a « + » alone on phones), and
// « + » in the margin's tools.
export function RequestsPage() {
  return (
    <>
      <MarginTools>
        <AddTool href="/conseils/nouvelle" label="Nouveau conseil" />
      </MarginTools>
      <PageHeader
        title="Conseils"
        description="Les conseils de vos fonds, côté conseiller comme côté gérant."
        actions={
          <>
            <BigAction href="/conseils/nouvelle" className="hidden sm:inline-flex">
              Nouveau conseil
            </BigAction>
            <AddTool href="/conseils/nouvelle" label="Nouveau conseil" className="sm:hidden" />
          </>
        }
      />
      <RequestList />
    </>
  );
}
