"use client";
// The tools in the page's left margin, from lg up: a column of round icons beside the side bar,
// fixed while the page scrolls, always in the same order.
// - First, on every page but the home page (the app's root), the arrow back to the page visited
//   before (within the app; with none, the home page). MarginBar, in the signed-in layout.
// - Under it, what the page lets one do (« + » to create…): the page gives them with <MarginTools>,
//   which places them in the bar.
// Each icon says what it does in a tooltip and to screen readers. Below lg there is no margin: the
// pages show their own buttons instead (with lg:hidden).
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { IoAdd, IoArrowBack } from "react-icons/io5";

const SLOT_ID = "margin-tools";
// Every tool looks the same: a blue outline, the light blue background only on hover
const ROUND =
  "inline-flex h-8 w-8 items-center justify-center rounded-full border border-bleu-atlantis/40 text-bleu-atlantis transition-colors hover:border-bleu-atlantis hover:bg-bleu-atlantis/10";

export function MarginBar() {
  const router = useRouter();
  const path = usePathname();
  // The pages visited in the app, to know whether there is one to go back to: going to the one
  // before the last is a step back (it leaves the list), anything else a step forward
  const visited = useRef<string[]>([]);
  const [canGoBack, setCanGoBack] = useState(false);
  useEffect(() => {
    const stack = visited.current;
    if (stack.at(-1) === path) return;
    if (stack.at(-2) === path) stack.pop();
    else stack.push(path);
    setCanGoBack(stack.length > 1);
  }, [path]);

  return (
    <nav aria-label="Outils de la page" className="fixed top-8 z-30 hidden flex-col items-center gap-4 lg:left-48 lg:flex lg:w-8 xl:w-12 2xl:w-20">
      {path !== "/" && (
        <button type="button" aria-label="Retour" title="Retour" onClick={() => (canGoBack ? router.back() : router.push("/"))} className={ROUND}>
          <IoArrowBack className="h-5 w-5" aria-hidden />
        </button>
      )}
      <div id={SLOT_ID} className="flex flex-col items-center gap-4" />
    </nav>
  );
}

// The page's own tools, placed under the arrow in the margin's bar
export function MarginTools({ children }: { children: ReactNode }) {
  const [slot, setSlot] = useState<HTMLElement | null>(null);
  useEffect(() => setSlot(document.getElementById(SLOT_ID)), []);
  return slot ? createPortal(children, slot) : null;
}

export function ToolLink({ href, label, icon, className = "" }: { href: string; label: string; icon: ReactNode; className?: string }) {
  return (
    <Link href={href} aria-label={label} title={label} className={`${ROUND} ${className}`}>
      {icon}
    </Link>
  );
}

// « + »: in the margin's bar, or (className="lg:hidden") at the top right of a page's header on
// phones. href: a page to go to; onClick instead: something that opens in this page (a form in its
// column).
export function AddTool({ href, onClick, label, className = "" }: { href?: string; onClick?: () => void; label: string; className?: string }) {
  const icon = <IoAdd className="h-5 w-5" aria-hidden />;
  const tool = onClick ? (
    <button type="button" onClick={onClick} aria-label={label} title={label} className={ROUND}>
      {icon}
    </button>
  ) : (
    <ToolLink href={href ?? "/"} label={label} icon={icon} />
  );
  return className ? <span className={`inline-flex ${className}`}>{tool}</span> : tool;
}
