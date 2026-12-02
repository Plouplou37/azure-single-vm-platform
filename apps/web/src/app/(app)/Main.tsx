"use client";
// The page area, under the bar (beside it from lg up): the width of the screen, less a margin on
// each side that grows with it (32, 48, then 80 px). The lists with their column on the left (the
// administration, the conseils, the funds, the publications) also hold to the height of the screen.
// A conseil's page places itself over the whole screen, with the same margins (RequestDetailPage).
import { usePathname } from "next/navigation";
import type { ReactNode } from "react";

export const PAGE_MARGINS = "px-4 sm:px-6 lg:px-8 xl:px-12 2xl:px-20";

export function Main({ children }: { children: ReactNode }) {
  const path = usePathname();
  const framed = path.startsWith("/admin") || ["/conseils", "/fonds", "/publications", "/publications/gestion"].includes(path);
  return (
    <main
      className={`flex w-full flex-col gap-5 pb-12 pt-20 sm:gap-6 sm:pt-24 lg:pt-8 ${PAGE_MARGINS} ${
        // From lg up the lists hold to the height of the screen: the header and tabs never move, the
        // columns under them scroll each on its own (SideLayout)
        framed ? "lg:h-[100dvh] lg:overflow-hidden lg:pb-4" : ""
      }`}
    >
      {children}
    </main>
  );
}
