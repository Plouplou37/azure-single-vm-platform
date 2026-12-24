"use client";
// An image document as an address the page can draw. The API refuses an <img> pointing at it
// (app.ts, pageRequestsOnly): the page fetches its bytes (GET /api/documents/:id?preview=1,
// recorded as a preview) and keeps them in memory while it is shown. error: an API error code.
import { useEffect, useState } from "react";

export function useImageUrl(id: number, contentType: string): { src: string | null; error: string | null } {
  const [state, setState] = useState<{ src: string | null; error: string | null }>({ src: null, error: null });
  useEffect(() => {
    let url: string | null = null;
    let live = true;
    setState({ src: null, error: null });
    void (async () => {
      try {
        const res = await fetch(`/api/documents/${id}?preview=1`);
        if (!res.ok) {
          const body = (await res.json().catch(() => null)) as { error?: string } | null;
          if (live) setState({ src: null, error: String(body?.error ?? "unknown") });
          return;
        }
        const bytes = await res.arrayBuffer();
        if (!live) return;
        url = URL.createObjectURL(new Blob([bytes], { type: contentType }));
        setState({ src: url, error: null });
      } catch {
        if (live) setState({ src: null, error: "network" });
      }
    })();
    return () => {
      live = false;
      if (url) URL.revokeObjectURL(url);
    };
  }, [id, contentType]);
  return state;
}
