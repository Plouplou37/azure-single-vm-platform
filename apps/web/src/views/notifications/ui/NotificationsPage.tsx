"use client";
// The notifications page: one entry per request, the most recent activity first, with what is new
// on it ("5 nouvelles réponses · prise en charge"). Opening one goes to the request, which marks it
// read. "Tout marquer comme lu" empties the bell. Updated live.
import { useCallback, useEffect, useState } from "react";
import { IoCheckmarkDone } from "react-icons/io5";
import { NotificationItem, type NotificationEntry } from "@/entities/notification";
import { api } from "@/shared/api";
import { errorMessage } from "@/shared/lib";
import { useLive } from "@/shared/lib/live";
import { Alert, Button, EmptyState, Loading, PageHeader } from "@/shared/ui";

type Page = { rows: NotificationEntry[]; more: boolean };

export function NotificationsPage() {
  const [rows, setRows] = useState<NotificationEntry[] | null>(null);
  const [more, setMore] = useState(false);
  const [unreadOnly, setUnreadOnly] = useState(false);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  // before: the lastId of the oldest entry shown, to add the next page; none: start again
  const load = useCallback(
    async (before?: number) => {
      const params = new URLSearchParams();
      if (unreadOnly) params.set("unread", "1");
      if (before) params.set("before", String(before));
      const result = await api<Page>(`/notifications?${params}`);
      if (!result.ok) return setError(errorMessage(result.error));
      setRows((previous) => (before ? [...(previous ?? []), ...result.data.rows] : result.data.rows));
      setMore(result.data.more);
    },
    [unreadOnly],
  );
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
      <PageHeader title="Notifications" description="Ce qui s'est passé sur les conseils que vous suivez." />

      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <label className="flex min-h-10 cursor-pointer items-center gap-2 self-start rounded-md border bg-surface px-3 text-sm sm:min-h-[34px]">
          <input type="checkbox" checked={unreadOnly} onChange={(e) => setUnreadOnly(e.target.checked)} className="accent-[#3ea0d9]" />
          Non lues seulement
        </label>
        <Button variant="outlined" busy={busy} disabled={!anyUnread} onClick={() => void readAll()} icon={<IoCheckmarkDone className="h-4 w-4" />}>
          Tout marquer comme lu
        </Button>
      </div>
      <Alert>{error}</Alert>

      {!rows ? (
        <Loading />
      ) : rows.length === 0 ? (
        <EmptyState>{unreadOnly ? "Aucune notification non lue." : "Aucune notification pour l'instant."}</EmptyState>
      ) : (
        <ul className="flex flex-col overflow-hidden rounded-lg border bg-surface">
          {rows.map((n) => (
            <li key={n.request.id} className="border-b last:border-b-0">
              <NotificationItem entry={n} />
            </li>
          ))}
        </ul>
      )}

      {more && rows && (
        <Button variant="outlined" onClick={() => void load(rows[rows.length - 1]!.lastId)} className="self-center">
          Plus anciennes
        </Button>
      )}
    </>
  );
}
