import { redirect } from "next/navigation";
import type { ReactNode } from "react";
import { getMe } from "@/entities/user/server";
import { MarginBar } from "@/shared/ui";
import { Navbar } from "@/widgets/navbar";
import { Main } from "./Main";

export const dynamic = "force-dynamic";

// Every page of the platform: signed-in users only (the API checks it again on every request),
// the bar (at the top, on the left from lg up), a plain background on a fixed, screen-sized layer,
// and the page area (Main.tsx), beside the bar from lg up.
export default async function PlatformLayout({ children }: { children: ReactNode }) {
  const me = await getMe();
  if (!me) redirect("/connexion");

  return (
    <div className="min-h-[100dvh] lg:pl-48">
      <div aria-hidden className="pointer-events-none fixed inset-0 -z-10">
        <div className="bg-backdrop-gray-8 h-full w-full" />
      </div>
      <Navbar user={me} />
      {/* The left margin's tools (from lg up): back, then each page's own */}
      <MarginBar />
      <Main>{children}</Main>
    </div>
  );
}
