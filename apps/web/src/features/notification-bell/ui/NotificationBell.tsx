"use client";
// The bell: the number of conseils with something unread, updated live.
// - In the side bar (computers, `popover`): a click opens the latest notifications in a panel
//   beside the bar, without leaving the page; "Tout marquer comme lu", and a link to the full page.
// - In the top bar (phones and tablets): a link to the notifications page, more readable there.
import { CloseButton, Popover, PopoverButton, PopoverPanel, useClose } from "@headlessui/react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useCallback, useEffect, useState } from "react";
import { IoCheckmarkDone, IoNotificationsOutline } from "react-icons/io5";
import { NotificationItem, type NotificationEntry } from "@/entities/notification";
import { api } from "@/shared/api";
import { errorMessage } from "@/shared/lib";
import { useLive } from "@/shared/lib/live";
import { Spinner } from "@/shared/ui";

const SHOWN = 15;

function useUnread() {
  const path = usePathname();
  const [unread, setUnread] = useState(0);
  const load = useCallback(async () => {
    const result = await api<{ unread: number }>("/notifications/count");
    if (result.ok) setUnread(result.data.unread);
  }, []);
  useEffect(() => void load(), [load, path]); // and after each page change (read on another page)
  useLive("notification", () => void load());
  return unread;
}

const labelOf = (unread: number) => (unread ? `Notifications : du nouveau sur ${unread} conseil${unread > 1 ? "s" : ""}` : "Notifications");

function Badge({ unread, small }: { unread: number; small: boolean }) {
  if (unread === 0) return null;
  return (
    <span
      aria-hidden
      className={`absolute inline-flex items-center justify-center rounded-full bg-theme-error px-1 font-semibold text-white ${
        small ? "right-0 top-0 min-w-[16px] text-[9px] leading-[16px]" : "right-0.5 top-0.5 min-w-[18px] text-[10px] leading-[18px]"
      }`}
    >
      {unread > 99 ? "99+" : unread}
    </span>
  );
}

// The panel's content, loaded each time it opens and kept up to date while open
function LatestNotifications() {
  const close = useClose();
  const [rows, setRows] = useState<NotificationEntry[] | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    const result = await api<{ rows: NotificationEntry[] }>("/notifications");
    if (result.ok) setRows(result.data.rows.slice(0, SHOWN));
    else setError(errorMessage(result.error));
  }, []);
  useEffect(() => void load(), [load]);
  useLive("notification", () => void load());

  async function readAll() {
    setBusy(true);
    const result = await api("/notifications/read-all", {});
    setBusy(false);
    if (!result.ok) return setError(errorMessage(result.error));
    void load();
  }

  const anyUnread = (rows ?? []).some((n) => n.unread > 0);
  return (
    <>
      <header className="flex items-center justify-between gap-3 border-b px-4 py-3">
        <h2 className="eyebrow">Notifications</h2>
        <button
          type="button"
          onClick={() => void readAll()}
          disabled={!anyUnread || busy}
          className="inline-flex items-center gap-1 text-xs font-medium text-bleu-atlantis hover:underline disabled:cursor-default disabled:text-content-muted disabled:no-underline"
        >
          <IoCheckmarkDone className="h-4 w-4" aria-hidden />
          Tout marquer comme lu
        </button>
      </header>
      <div className="min-h-0 flex-1 overflow-y-auto">
        {error ? (
          <p className="px-4 py-3 text-sm text-theme-error">{error}</p>
        ) : !rows ? (
          <div className="flex justify-center py-6">
            <Spinner />
          </div>
        ) : rows.length === 0 ? (
          <p className="px-4 py-6 text-center text-sm text-content-secondary">Aucune notification pour l'instant.</p>
        ) : (
          <ul className="flex flex-col">
            {rows.map((n) => (
              <li key={n.request.id} className="border-b last:border-b-0">
                <NotificationItem entry={n} compact onOpen={close} />
              </li>
            ))}
          </ul>
        )}
      </div>
      <CloseButton as={Link} href="/notifications" className="border-t px-4 py-2.5 text-center text-xs font-medium text-bleu-atlantis hover:bg-surface-hover">
        Voir toutes les notifications
      </CloseButton>
    </>
  );
}

export function NotificationBell({ popover = false }: { popover?: boolean }) {
  const path = usePathname();
  const unread = useUnread();
  const label = labelOf(unread);

  if (popover) {
    return (
      <Popover className="relative">
        <PopoverButton
          aria-label={label}
          title={label}
          className="relative inline-flex h-9 w-9 items-center justify-center rounded-lg transition-colors hover:text-bleu-atlantis focus:outline-none data-[open]:text-bleu-atlantis"
        >
          <IoNotificationsOutline className="h-5 w-5" aria-hidden />
          <Badge unread={unread} small />
        </PopoverButton>
        <PopoverPanel
          anchor="right end"
          transition
          className="z-50 flex max-h-[min(36rem,85dvh)] w-96 flex-col overflow-hidden rounded-2xl border bg-surface shadow-lg transition duration-150 ease-out [--anchor-gap:1.75rem] focus:outline-none data-[closed]:scale-95 data-[closed]:opacity-0"
        >
          <LatestNotifications />
        </PopoverPanel>
      </Popover>
    );
  }

  return (
    <Link
      href="/notifications"
      aria-label={label}
      title={label}
      aria-current={path === "/notifications" ? "page" : undefined}
      className="relative inline-flex h-10 w-10 items-center justify-center rounded-lg transition-colors hover:text-bleu-atlantis aria-[current=page]:text-bleu-atlantis"
    >
      <IoNotificationsOutline className="h-6 w-6" aria-hidden />
      <Badge unread={unread} small={false} />
    </Link>
  );
}
