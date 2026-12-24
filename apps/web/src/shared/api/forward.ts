// What a server component's call to the API carries from the visitor's request: their session
// cookie, and the browser's Fetch Metadata. The API refuses, before reading the session, a request
// made as an image, a frame or a script, or sent from another site of the same domain
// (pageRequestsOnly, apps/api/src/app.ts), because some of its GETs write in the caller's name. A
// page of the site loaded that way (<img src="/fonds/12">, from a publication or a same-site host)
// must not get past it by being rendered here: the API then refuses its calls too, and the page
// renders as for someone signed out.
const FETCH_METADATA = ["sec-fetch-dest", "sec-fetch-site"] as const;

export function forwardedHeaders(incoming: { get(name: string): string | null }): Record<string, string> {
  const out: Record<string, string> = { cookie: incoming.get("cookie") ?? "" };
  for (const name of FETCH_METADATA) {
    const value = incoming.get(name);
    if (value) out[name] = value;
  }
  return out;
}
