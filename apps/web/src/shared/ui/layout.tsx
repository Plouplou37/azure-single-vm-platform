// Page building blocks, after the sibling app: section titles with the gradient hairline,
// white cards (optionally with the navy-to-gold side rail), alerts, page headers, empty states.
import type { ReactNode } from "react";

// Small uppercase title followed by a gradient line running to the edge; an action can sit at the end
export function SectionTitle({ title, action, className = "" }: { title: ReactNode; action?: ReactNode; className?: string }) {
  return (
    <div className={`flex w-full min-w-0 items-center gap-2 ${className}`}>
      <h2 className="eyebrow-graph-title min-w-0 truncate leading-[1.2]">{title}</h2>
      <div className="hairline-gradient h-px flex-grow opacity-50" aria-hidden />
      {action && <div className="flex shrink-0 items-center">{action}</div>}
    </div>
  );
}

// A white card. rail: the navy-to-gold stripe on the left, for the main block of a page.
export function Card({
  title,
  action,
  rail = false,
  className = "",
  children,
}: {
  title?: ReactNode;
  action?: ReactNode;
  rail?: boolean;
  className?: string;
  children: ReactNode;
}) {
  return (
    <section className={`relative flex min-w-0 flex-col gap-4 overflow-hidden rounded-lg border bg-surface p-4 shadow-sm sm:p-5 ${className}`}>
      {rail && <span className="side-gradient absolute inset-y-0 left-0 w-1" aria-hidden />}
      {title && <SectionTitle title={title} action={action} />}
      {children}
    </section>
  );
}

// A column on the left from lg up, as the map of access: filters, what to create, or the selected
// item's sheet, narrow; the list takes all the rest of the width. From lg up the two fill the height
// left in the page (Main fixes it, under the page's header) and each scrolls on its own, the left
// one without a scrollbar (pb-1: the last card's shadow is not cut). Below lg the column comes
// first, above the list, and the page scrolls.
export function SideLayout({ side, sideLabel, children }: { side: ReactNode; sideLabel: string; children: ReactNode }) {
  return (
    <div className="flex flex-col gap-4 lg:min-h-0 lg:flex-1 lg:flex-row">
      <aside aria-label={sideLabel} className="no-scrollbar flex w-full flex-col gap-4 lg:h-full lg:w-80 lg:[&>*]:shrink-0 lg:shrink-0 lg:overflow-y-auto lg:overscroll-contain lg:pb-1">
        {side}
      </aside>
      <div className="flex min-w-0 flex-1 flex-col gap-4 lg:h-full lg:overflow-y-auto lg:[&>*]:shrink-0 lg:overscroll-contain lg:pb-1">{children}</div>
    </div>
  );
}

// Page title and short description; its actions (round icons) on the title's line, at the top right
export function PageHeader({ title, description, actions }: { title: string; description?: ReactNode; actions?: ReactNode }) {
  return (
    <header className="flex items-start justify-between gap-3">
      <div className="min-w-0">
        <h1 className="text-xl font-medium tracking-tight sm:text-2xl">{title}</h1>
        {description && <p className="mt-1 text-sm text-content-secondary">{description}</p>}
      </div>
      {actions && <div className="flex shrink-0 gap-2">{actions}</div>}
    </header>
  );
}

type Tone = "error" | "success" | "warning";

// Banner above or under a form (globals.css .alert); renders nothing when empty
export function Alert({ tone = "error", children }: { tone?: Tone; children: ReactNode }) {
  if (!children) return null;
  return (
    <div role={tone === "error" ? "alert" : "status"} className={`alert alert-${tone}`}>
      {children}
    </div>
  );
}

export function Note({ children, className = "" }: { children: ReactNode; className?: string }) {
  return <p className={`text-sm text-content-secondary ${className}`}>{children}</p>;
}

export function EmptyState({ children }: { children: ReactNode }) {
  return <p className="px-4 py-8 text-center text-sm text-content-muted">{children}</p>;
}
