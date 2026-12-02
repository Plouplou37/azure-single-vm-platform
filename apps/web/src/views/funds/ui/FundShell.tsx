// The frame of every page of a fund: its header over the whole width, then, under it, its tabs and
// their content in the middle; on very large screens (2xl, 1536 px and more) its latest
// communications and documents on the left, and the preview of the one picked on the right, both
// staying in view while the page scrolls. Below 2xl, only the middle column.
import type { ReactNode } from "react";
import type { FundDetail } from "@/entities/fund";
import { FundPreviewPanel, FundPreviewProvider, FundSideModules } from "@/widgets/fund-preview";
import { FundHeader, FundSectionTabs } from "./FundHeader";

// backToList: false for someone who follows only this fund (no list to go back to)
export function FundShell({ fund, backToList, children }: { fund: FundDetail; backToList: boolean; children: ReactNode }) {
  return (
    <FundPreviewProvider key={fund.id}>
      <FundHeader fund={fund} backToList={backToList} />
      <div className="flex flex-col gap-5 sm:gap-6 2xl:grid 2xl:grid-cols-[17rem_minmax(0,1fr)_26rem] 2xl:items-start 2xl:gap-6">
        <aside aria-label="Dernières communications et documents du fonds" className="hidden 2xl:sticky 2xl:top-8 2xl:flex 2xl:flex-col 2xl:gap-5">
          <FundSideModules fundId={fund.id} />
        </aside>
        <div className="flex min-w-0 flex-col gap-5 sm:gap-6">
          <FundSectionTabs fund={fund} />
          {children}
        </div>
        <aside
          aria-label="Aperçu"
          className="hidden 2xl:sticky 2xl:top-8 2xl:block 2xl:max-h-[calc(100dvh-4rem)] 2xl:overflow-y-auto"
        >
          <FundPreviewPanel />
        </aside>
      </div>
    </FundPreviewProvider>
  );
}
