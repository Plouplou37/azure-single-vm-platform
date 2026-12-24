// Calls from the Next.js server to the API, with the visitor's session cookie and Fetch Metadata
// (forward.ts): web holds no token of its own, the API decides what the visitor may see. Server
// components only.
import { headers } from "next/headers";
import { forwardedHeaders } from "./forward.ts";

// On the VM, API_URL=http://api:4000 (internal Docker network); on a PC, the API started with npm run dev
export const apiUrl = process.env.API_URL ?? "http://localhost:4000";

export async function apiGet<T>(path: string): Promise<T | null> {
  const sent = forwardedHeaders(await headers());
  try {
    const res = await fetch(`${apiUrl}/api${path}`, { headers: sent, cache: "no-store" });
    return res.ok ? ((await res.json()) as T) : null;
  } catch {
    return null;
  }
}
