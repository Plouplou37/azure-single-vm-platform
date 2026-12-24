// The header of the publications pages: title, "Nouvelle publication" for those allowed to publish
// (at the top right, as on the home page, a « + » alone on phones; « + » in the margin's tools),
// and the tabs Fil / Gestion for them, the administrators and the auditors.
import type { User } from "@/entities/user";
import { AddTool, BigAction, LinkTabs, MarginTools, PageHeader } from "@/shared/ui";

export const managesPublications = (user: User) => user.canPublish || user.isAdmin || user.isAuditor;

export function PublicationsHeader({ user }: { user: User }) {
  return (
    <>
      {user.canPublish && (
        <MarginTools>
          <AddTool href="/publications/nouvelle" label="Nouvelle publication" />
        </MarginTools>
      )}
      <PageHeader
        title="Publications"
        description="Les informations des gérants : lettres, notes, actualités des fonds, informations réglementaires."
        actions={
          user.canPublish ? (
            <>
              <BigAction href="/publications/nouvelle" className="hidden sm:inline-flex">
                Nouvelle publication
              </BigAction>
              <AddTool href="/publications/nouvelle" label="Nouvelle publication" className="sm:hidden" />
            </>
          ) : undefined
        }
      />
      {managesPublications(user) && (
        <LinkTabs
          label="Sections des publications"
          tabs={[
            { href: "/publications", label: "Fil", exact: true },
            { href: "/publications/gestion", label: user.canPublish && !user.isAdmin && !user.isAuditor ? "Mes publications" : "Gestion" },
          ]}
        />
      )}
    </>
  );
}
