// Calls from the browser to the API, at the same address (/api is forwarded by Caddy on the VM,
// by Next.js on a PC). The browser adds the Origin header and the session cookie itself.
export type ApiResult<T> = { ok: true; data: T } | { ok: false; error: string };

export async function api<T = unknown>(path: string, body?: unknown): Promise<ApiResult<T>> {
  try {
    const res = await fetch(`/api${path}`, {
      method: body === undefined ? "GET" : "POST",
      headers: body === undefined ? {} : { "content-type": "application/json" },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    const data = res.status === 204 ? null : await res.json().catch(() => null);
    return res.ok ? { ok: true, data: data as T } : { ok: false, error: String(data?.error ?? "unknown") };
  } catch {
    return { ok: false, error: "network" };
  }
}
