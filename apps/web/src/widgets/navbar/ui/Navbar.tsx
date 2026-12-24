"use client";
// The bar of every signed-in page, after the sibling app: fixed, translucent and blurred.
// - From lg up (computers), on the left of the screen, down its whole height, rounded on the right:
//   spaced-out logo centred at the top, the search below it, then the sections; at the bottom
//   « Donner mon avis », then the account icon on the left and the bell on the right.
// - Below lg, at the top, rounded at the bottom: logo on the left, search, bell and account icon on
//   the right; the sections in the middle from md up, in a panel opened by a button below md.
// « Donner mon avis » is also in the account menu and in the phones' panel (no room for one more
// icon in the top bar). Auditors change nothing: none for them (the API would refuse it).
import { CloseButton, Dialog, DialogPanel, Menu, MenuButton, MenuItem, MenuItems, MenuSeparator } from "@headlessui/react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useState } from "react";
import { IoChatbubbleEllipsesOutline, IoClose, IoLogOutOutline, IoMenu, IoPersonCircleOutline, IoPersonOutline } from "react-icons/io5";
import { roleBadge, RoleBadge, type User } from "@/entities/user";
import { GlobalSearch } from "@/features/global-search";
import { NotificationBell } from "@/features/notification-bell";
import { FeedbackDialog } from "@/features/send-feedback";

type Section = { href: string; label: string };

// No "Accueil": the OVERLOOK logo is the link to the home page.
function sectionsFor(user: User): Section[] {
  const sections: Section[] = [
    { href: "/conseils", label: "Conseils" },
    { href: "/fonds", label: "Fonds" },
    { href: "/publications", label: "Publications" },
  ];
  if (user.isAdmin || user.isAuditor) sections.push({ href: "/admin", label: "Administration" });
  return sections;
}

// Sign-out is a POST (another site cannot trigger it); the API answers with a redirect to /
function SignOutButton({ className, children }: { className: string; children: React.ReactNode }) {
  return (
    <form method="post" action="/api/auth/logout">
      <button type="submit" className={className}>
        {children}
      </button>
    </form>
  );
}

// The account icon and its menu: who is signed in, their account page, « Donner mon avis », sign-out
function AccountMenu({
  user,
  anchor,
  className,
  onFeedback,
}: {
  user: User;
  anchor: "bottom end" | "right end";
  className: string;
  onFeedback: (() => void) | null;
}) {
  const who = user.name || user.email;
  return (
    <Menu as="div" className={className}>
      <MenuButton
        aria-label="Mon compte"
        title={who}
        className="inline-flex h-10 w-10 items-center justify-center rounded-lg transition-colors hover:text-bleu-atlantis data-[open]:text-bleu-atlantis"
      >
        <IoPersonCircleOutline className="h-7 w-7" aria-hidden />
      </MenuButton>
      <MenuItems
        anchor={anchor}
        transition
        className="z-50 min-w-56 [--anchor-gap:0.5rem] overflow-hidden rounded-2xl border bg-surface shadow-lg transition duration-150 ease-out focus:outline-none data-[closed]:scale-95 data-[closed]:opacity-0"
      >
        <div className="border-b px-4 py-3">
          <p className="eyebrow truncate">{who}</p>
          {user.name && <p className="mt-0.5 truncate text-xs text-content-secondary">{user.email}</p>}
          {roleBadge(user) && (
            <p className="mt-1.5">
              <RoleBadge>{roleBadge(user)}</RoleBadge>
            </p>
          )}
        </div>
        <MenuItem>
          <Link
            href="/compte"
            className="flex w-full items-center gap-2 border-l-2 border-transparent px-4 py-2.5 text-xs font-medium transition-colors data-[focus]:border-bleu-atlantis data-[focus]:text-bleu-atlantis hover:border-bleu-atlantis hover:text-bleu-atlantis"
          >
            <IoPersonOutline className="h-4 w-4 shrink-0" aria-hidden />
            Mon compte
          </Link>
        </MenuItem>
        {onFeedback && (
          <MenuItem>
            <button
              type="button"
              onClick={onFeedback}
              className="flex w-full items-center gap-2 border-l-2 border-transparent px-4 py-2.5 text-xs font-medium transition-colors data-[focus]:border-bleu-atlantis data-[focus]:text-bleu-atlantis hover:border-bleu-atlantis hover:text-bleu-atlantis"
            >
              <IoChatbubbleEllipsesOutline className="h-4 w-4 shrink-0" aria-hidden />
              Donner mon avis
            </button>
          </MenuItem>
        )}
        <MenuSeparator className="h-px bg-border" />
        <MenuItem>
          <SignOutButton className="flex w-full items-center gap-2 border-l-2 border-transparent px-4 py-2.5 text-xs font-medium transition-colors data-[focus]:border-theme-error data-[focus]:text-theme-error hover:border-theme-error hover:text-theme-error">
            <IoLogOutOutline className="h-4 w-4 shrink-0" aria-hidden />
            Se déconnecter
          </SignOutButton>
        </MenuItem>
      </MenuItems>
    </Menu>
  );
}

export function Navbar({ user }: { user: User }) {
  const path = usePathname();
  const [open, setOpen] = useState(false);
  const [feedbackOpen, setFeedbackOpen] = useState(false);
  const canGiveFeedback = !user.isAuditor;
  const giveFeedback = canGiveFeedback ? () => setFeedbackOpen(true) : null;
  const sections = sectionsFor(user);
  const current = (s: Section) => path === s.href || path.startsWith(`${s.href}/`);
  const who = user.name || user.email;

  return (
    <>
      {/* Computers: the bar on the left */}
      <header className="nav-bg fixed inset-y-4 left-0 z-40 hidden w-48 flex-col rounded-r-xl border-y border-r shadow-md backdrop-blur-sm lg:flex">
        {/* The letter spacing also follows the last letter: as much padding on the left keeps the word centred */}
        <Link href="/" className="logo-gradient-hover flex h-16 shrink-0 items-center justify-center whitespace-nowrap pl-[0.2em] text-xl tracking-[0.2em]">
          OVERLOOK
        </Link>
        <GlobalSearch inSideBar />
        <nav aria-label="Sections" className="flex flex-col gap-2 px-5 py-4">
          {sections.map((s) => (
            <div key={s.href} className="flex items-center justify-between gap-1">
              <Link
                href={s.href}
                aria-current={current(s) ? "page" : undefined}
                className={`analysis-link ${current(s) ? "!text-bleu-atlantis" : ""}`}
              >
                {s.label}
              </Link>
            </div>
          ))}
        </nav>
        <div className="mt-auto">
          {canGiveFeedback && (
            <div className="px-3 pb-3">
              <button
                type="button"
                onClick={() => setFeedbackOpen(true)}
                className="flex w-full items-center justify-center gap-2 rounded-lg border border-border/80 px-3 py-2 text-xs font-medium transition-colors hover:border-bleu-atlantis hover:text-bleu-atlantis"
              >
                <IoChatbubbleEllipsesOutline className="h-4 w-4 shrink-0" aria-hidden />
                Donner mon avis
              </button>
            </div>
          )}
          <div className="flex items-center justify-between border-t border-border/60 px-3 py-3">
            <AccountMenu user={user} anchor="right end" className="relative" onFeedback={giveFeedback} />
            <NotificationBell popover />
          </div>
        </div>
      </header>

      {/* Phones and tablets: the bar at the top */}
      <header className="nav-bg fixed inset-x-2 top-0 z-40 flex h-14 items-center gap-4 rounded-b-xl border-x border-b px-3 shadow-md backdrop-blur-sm sm:inset-x-4 sm:px-5 lg:hidden">
        <Link href="/" className="logo-gradient-hover shrink-0 whitespace-nowrap text-lg tracking-[0.2em] sm:text-xl">
          OVERLOOK
        </Link>

        {/* Centred on the screen, not in the space left between the logo and the account menu */}
        <nav aria-label="Sections" className="absolute left-1/2 hidden -translate-x-1/2 items-center gap-8 md:flex">
          {sections.map((s) => (
            <div key={s.href} className="flex items-center">
              <Link
                href={s.href}
                aria-current={current(s) ? "page" : undefined}
                className={`analysis-link ${current(s) ? "!text-bleu-atlantis" : ""}`}
              >
                {s.label}
              </Link>
            </div>
          ))}
        </nav>

        <div className="ml-auto flex items-center gap-1">
          <GlobalSearch />
          <NotificationBell />
          <AccountMenu user={user} anchor="bottom end" className="relative hidden md:block" onFeedback={giveFeedback} />

          {/* Phone and small tablet: one button opens the panel */}
          <button
            type="button"
            onClick={() => setOpen(true)}
            aria-label="Ouvrir le menu"
            className="inline-flex h-10 w-10 items-center justify-center rounded-md hover:bg-surface-hover md:hidden"
          >
            <IoMenu className="h-6 w-6" aria-hidden />
          </button>
        </div>
      </header>

      <Dialog open={open} onClose={setOpen} className="relative z-50 md:hidden">
        <div className="modal-backdrop fixed inset-0" aria-hidden />
        <DialogPanel
          transition
          className="pb-safe fixed inset-x-0 top-0 flex max-h-[100dvh] flex-col overflow-y-auto rounded-b-2xl bg-surface shadow-xl transition duration-200 ease-out data-[closed]:-translate-y-4 data-[closed]:opacity-0"
        >
          <div className="flex h-14 items-center justify-between border-b px-3">
            <CloseButton as={Link} href="/" className="text-lg tracking-[0.2em]">
              OVERLOOK
            </CloseButton>
            <CloseButton aria-label="Fermer le menu" className="inline-flex h-10 w-10 items-center justify-center rounded-md hover:bg-surface-hover">
              <IoClose className="h-6 w-6" aria-hidden />
            </CloseButton>
          </div>

          <div className="border-b px-4 py-3">
            <p className="eyebrow truncate">{who}</p>
            {user.name && <p className="mt-0.5 truncate text-sm text-content-secondary">{user.email}</p>}
            {roleBadge(user) && (
              <p className="mt-1.5">
                <RoleBadge>{roleBadge(user)}</RoleBadge>
              </p>
            )}
          </div>

          <nav aria-label="Sections" className="flex flex-col py-2">
            {sections.map((s) => (
              <div key={s.href} className="flex items-center">
                <CloseButton
                  as={Link}
                  href={s.href}
                  aria-current={current(s) ? "page" : undefined}
                  className={`flex-1 border-l-2 px-4 py-3 text-base ${
                    current(s) ? "border-bleu-atlantis font-medium text-bleu-atlantis" : "border-transparent"
                  }`}
                >
                  {s.label}
                </CloseButton>
              </div>
            ))}
          </nav>

          <div className="flex flex-col border-t px-4 pt-3">
            {canGiveFeedback && (
              <button
                type="button"
                onClick={() => {
                  setOpen(false);
                  setFeedbackOpen(true);
                }}
                className="flex items-center gap-2 py-2 text-base"
              >
                <IoChatbubbleEllipsesOutline className="h-5 w-5" aria-hidden />
                Donner mon avis
              </button>
            )}
            <CloseButton
              as={Link}
              href="/compte"
              aria-current={path === "/compte" ? "page" : undefined}
              className="flex items-center gap-2 py-2 text-base"
            >
              <IoPersonOutline className="h-5 w-5" aria-hidden />
              Mon compte
            </CloseButton>
            <SignOutButton className="flex w-full items-center gap-2 py-2 text-base text-theme-error">
              <IoLogOutOutline className="h-5 w-5" aria-hidden />
              Se déconnecter
            </SignOutButton>
          </div>
        </DialogPanel>
      </Dialog>

      {/* Outside the phone panel: it stays open once the panel has closed */}
      {canGiveFeedback && <FeedbackDialog open={feedbackOpen} onClose={() => setFeedbackOpen(false)} />}
    </>
  );
}
