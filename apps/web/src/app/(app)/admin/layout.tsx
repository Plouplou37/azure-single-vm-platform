import { redirect } from "next/navigation";
import type { ReactNode } from "react";
import { getMe } from "@/entities/user/server";
import { LinkTabs, Note, PageHeader } from "@/shared/ui";

// The map first: ranges, funds, organisations, accounts and access are all managed from it
const TABS = [
  { href: "/admin", label: "Carte des accès", exact: true },
  { href: "/admin/comptes", label: "Comptes" },
  { href: "/admin/categories", label: "Catégories de documents" },
  { href: "/admin/avis", label: "Avis des utilisateurs" },
  { href: "/admin/journal", label: "Journal d'audit" },
];

// Administrators, and auditors who read it. Anyone else: back to the home page. This only hides
// the pages; the real check is in the API, on every /api/admin request.
export default async function AdminLayout({ children }: { children: ReactNode }) {
  const me = await getMe();
  if (!me?.isAdmin && !me?.isAuditor) redirect("/");

  return (
    <>
      <PageHeader title="Administration" description="Gammes, fonds, organisations, comptes et accès, catégories de documents, avis des utilisateurs, journal d'audit." />
      {me.isAuditor && <Note>Compte auditeur : vous voyez tout, en lecture seule. Chaque page consultée est notée dans le journal d'audit.</Note>}
      <LinkTabs tabs={TABS} label="Sections de l'administration" />
      {/* All the height left under the tabs (Main fixes the page's from lg up): the lists' columns
          scroll inside it; anything taller scrolls here instead of moving the tabs */}
      <div className="no-scrollbar flex min-h-0 flex-1 flex-col gap-5 sm:gap-6 lg:overflow-y-auto">{children}</div>
    </>
  );
}
