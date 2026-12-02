"use client";
// Tabs that are links (each tab is a page), after the sibling app's admin tabs: muted text, the
// current one in blue, bold, with a 1px underline. On a phone the row scrolls sideways.
import Link from "next/link";
import { usePathname } from "next/navigation";

export type TabLink = { href: string; label: string; exact?: boolean };

export function LinkTabs({ tabs, label }: { tabs: TabLink[]; label: string }) {
  const path = usePathname();
  const current = (tab: TabLink) => (tab.exact ? path === tab.href : path === tab.href || path.startsWith(`${tab.href}/`));
  return (
    <nav aria-label={label} className="no-scrollbar -mx-4 overflow-x-auto px-4 sm:mx-0 sm:px-0">
      <ul className="flex min-w-max gap-5 border-b sm:gap-6">
        {tabs.map((tab) => (
          <li key={tab.href}>
            <Link
              href={tab.href}
              aria-current={current(tab) ? "page" : undefined}
              className={`relative -mb-px block whitespace-nowrap pb-2 pt-1 text-sm transition-colors ${
                current(tab) ? "font-semibold text-bleu-atlantis" : "text-content-muted hover:text-content"
              }`}
            >
              {tab.label}
              {current(tab) && <span className="absolute inset-x-0 bottom-0 h-px bg-bleu-atlantis" aria-hidden />}
            </Link>
          </li>
        ))}
      </ul>
    </nav>
  );
}
