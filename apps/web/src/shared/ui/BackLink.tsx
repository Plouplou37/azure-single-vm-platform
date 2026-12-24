// Back to a list, as an arrow alone (its name in a tooltip and for screen readers). Where it sits is
// the caller's: in the page's left margin beside the title from lg up, before it below.
import Link from "next/link";
import { IoArrowBack } from "react-icons/io5";

export function BackLink({ href, label, className = "" }: { href: string; label: string; className?: string }) {
  return (
    <Link
      href={href}
      aria-label={label}
      title={label}
      className={`inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-bleu-atlantis transition-colors hover:bg-bleu-atlantis/10 ${className}`}
    >
      <IoArrowBack className="h-5 w-5" aria-hidden />
    </Link>
  );
}
