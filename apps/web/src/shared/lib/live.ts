"use client";
// Browser only: import it from "@/shared/lib/live", never through the shared/lib barrel, which
// server components import too (a hook there breaks the production build).
//
// Live updates from the API (GET /api/stream, Server-Sent Events): one connection per browser tab,
// shared by every part of the page that listens, opened while at least one listens.
// The API sends hints only ("request 8 changed"); the listener reloads through the usual routes.
// After a cut (deployment, network), the browser reconnects by itself, and listeners are called
// with null: something may have been missed, reload anyway.
import { useEffect, useRef } from "react";

type Handler = (id: number | null) => void;

// request: a request changed (its id); notification: the person's notifications changed
const LIVE_TYPES = ["request", "notification"] as const;
type LiveType = (typeof LIVE_TYPES)[number];

const handlers = new Map<string, Set<Handler>>();
let source: EventSource | null = null;
let opened = false;

function connect() {
  if (source || typeof EventSource === "undefined") return;
  opened = false;
  source = new EventSource("/api/stream");
  source.onopen = () => {
    if (opened) handlers.forEach((set) => set.forEach((h) => h(null))); // back after a cut
    opened = true;
  };
  for (const type of LIVE_TYPES) {
    source.addEventListener(type, (event) => {
      let id: number | null = null;
      try {
        id = Number(JSON.parse((event as MessageEvent<string>).data).id) || null;
      } catch {
        // malformed hint: treat it as "reload anyway"
      }
      handlers.get(type)?.forEach((h) => h(id));
    });
  }
}

function disconnect() {
  if ([...handlers.values()].some((set) => set.size > 0)) return;
  source?.close();
  source = null;
}

// Calls `onChange` when something of this type changes (id), or may have (null). Several hints
// in a row lead to one call, 300 ms after the last: one reload, not five.
export function useLive(type: LiveType, onChange: Handler) {
  const latest = useRef(onChange);
  latest.current = onChange;

  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    let pending: number | null | undefined;
    const handler: Handler = (id) => {
      pending = pending === undefined || pending === id ? id : null; // two different ids: reload anyway
      clearTimeout(timer);
      timer = setTimeout(() => {
        const value = pending ?? null;
        pending = undefined;
        latest.current(value);
      }, 300);
    };
    if (!handlers.has(type)) handlers.set(type, new Set());
    handlers.get(type)!.add(handler);
    connect();
    return () => {
      clearTimeout(timer);
      handlers.get(type)!.delete(handler);
      disconnect();
    };
  }, [type]);
}
