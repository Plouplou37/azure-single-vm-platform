// One entry of the notifications: the conseil, what is new on it, its fund and when. A dot and a
// tinted background while something is unread. Used by the notifications page and the bell's popover.
import Link from "next/link";
import { parisTime } from "@/shared/lib";
import { describeEntry, type NotificationEntry } from "../model/types";

export function NotificationItem({ entry, onOpen, compact = false }: { entry: NotificationEntry; onOpen?: () => void; compact?: boolean }) {
  const { text, href } = describeEntry(entry);
  const unread = entry.unread > 0;
  return (
    <Link
      href={href}
      onClick={onOpen}
      className={`flex w-full items-start gap-3 transition-colors hover:bg-surface-hover ${compact ? "px-3 py-2.5" : "px-4 py-3"} ${unread ? "bg-bleu-atlantis/5" : ""}`}
    >
      <span aria-hidden className={`mt-1.5 h-2 w-2 shrink-0 rounded-full ${unread ? "bg-bleu-atlantis" : "bg-transparent"}`} />
      {/* Two lines: the conseil, its fund on the right; what is new, its date and time on the right */}
      <span className="flex min-w-0 flex-1 flex-col gap-0.5">
        <span className="flex items-baseline justify-between gap-3">
          <span className="min-w-0 truncate text-sm font-medium">{entry.request.subject}</span>
          <span className="max-w-[45%] shrink-0 truncate text-xs text-content-muted">{entry.fund.name}</span>
        </span>
        <span className="flex items-baseline justify-between gap-3">
          <span className={`min-w-0 truncate text-sm ${unread ? "text-content" : "text-content-secondary"}`}>
            {text}
            {unread && <span className="sr-only"> (non lu)</span>}
          </span>
          <time dateTime={entry.latest.createdAt} className="shrink-0 whitespace-nowrap text-xs tabular-nums text-content-muted">
            {parisTime(entry.latest.createdAt)}
          </time>
        </span>
      </span>
    </Link>
  );
}
