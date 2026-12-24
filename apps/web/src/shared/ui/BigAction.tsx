// The app's main actions, in large (« Nouveau conseil », « Nouvelle publication »): on the home
// page and at the top right of their lists. The full width on phones, unless className says otherwise.
import Link from "next/link";
import { IoAdd } from "react-icons/io5";

export function BigAction({ href, children, className = "" }: { href: string; children: string; className?: string }) {
  return (
    <Link
      href={href}
      className={`inline-flex min-h-14 w-full items-center justify-center gap-3 rounded-lg bg-primary-dark px-7 text-base font-medium text-white shadow-md transition-colors hover:bg-primary-dark/85 focus:outline-none focus-visible:ring-2 focus-visible:ring-primary/40 sm:w-auto sm:text-lg ${className}`}
    >
      <IoAdd className="h-6 w-6 shrink-0" aria-hidden />
      {children}
    </Link>
  );
}
