"use client";
// What the preview panel shows: the communication or the document picked in the side modules.
// Shared by the modules (left) and the panel (right) of one fund's pages; it stays when the user
// moves from one tab to another.
import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from "react";
import type { FundDocument } from "@/entities/fund";
import type { OfficialDocument } from "@/entities/official-document";

// An official document comes with the name of its category and its share class in words
export type Selected =
  | { kind: "publication"; id: number }
  | { kind: "document"; document: FundDocument }
  | { kind: "official"; document: OfficialDocument; category: string; shareClass: string | null }
  | null;

type Preview = {
  selected: Selected;
  select: (item: Selected) => void;
  readIds: ReadonlySet<number>; // publications opened in the panel: no longer "unread"
  markRead: (id: number) => void;
};

const Context = createContext<Preview>({ selected: null, select: () => {}, readIds: new Set(), markRead: () => {} });

export function FundPreviewProvider({ children }: { children: ReactNode }) {
  const [selected, select] = useState<Selected>(null);
  const [readIds, setReadIds] = useState<ReadonlySet<number>>(new Set());
  const markRead = useCallback((id: number) => setReadIds((ids) => (ids.has(id) ? ids : new Set([...ids, id]))), []);
  const value = useMemo(() => ({ selected, select, readIds, markRead }), [selected, readIds, markRead]);
  return <Context.Provider value={value}>{children}</Context.Provider>;
}

export const useFundPreview = () => useContext(Context);

// The side modules exist from 1536 px (Tailwind's 2xl) only: below, nothing is loaded at all
export function useWideScreen(): boolean {
  const [wide, setWide] = useState(false);
  useEffect(() => {
    const query = window.matchMedia("(min-width: 1536px)");
    const update = () => setWide(query.matches);
    update();
    query.addEventListener("change", update);
    return () => query.removeEventListener("change", update);
  }, []);
  return wide;
}
