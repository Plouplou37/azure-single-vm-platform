import type { ReactNode } from "react";
import { redirect } from "next/navigation";
import { getMe } from "@/entities/user/server";
import { PublicationsHeader } from "@/views/publications";

// The tabs Fil and Gestion share their header: it stays in place from one to the other, so a
// bubble closed on one stays closed on the other (it comes back only on leaving the publications)
export default async function PublicationsListLayout({ children }: { children: ReactNode }) {
  const me = await getMe();
  if (!me) redirect("/connexion");
  return (
    <>
      <PublicationsHeader user={me} />
      {children}
    </>
  );
}
