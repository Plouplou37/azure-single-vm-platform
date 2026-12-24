// Sending e-mails through Microsoft Graph, from one mailbox (MAIL_FROM, info@…), with the platform's
// app registration in the management company's Entra tenant (client credentials: a client secret).
// The right to send is given in Exchange Online only, and limited to that mailbox (RBAC for
// Applications, docs/operations.md, "E-mails through Microsoft Graph"): a leaked secret cannot send as anyone else.
// The logs carry the HTTP status and Microsoft's error code, never the secret or the token.
import type { Mail, Mailer } from "./mail.ts";

export type GraphConfig = { tenantId: string; clientId: string; clientSecret: string; from: string };

const SETTINGS = { tenantId: "GRAPH_TENANT_ID", clientId: "GRAPH_CLIENT_ID", clientSecret: "GRAPH_CLIENT_SECRET", from: "MAIL_FROM" } as const;
const LOGIN = "https://login.microsoftonline.com";
const GRAPH = "https://graph.microsoft.com/v1.0";
const TIMEOUT_MS = 15_000; // a call that hangs must not block the notification task
const ATTEMPTS = 3; // throttled (429) or unavailable (503): Graph has not taken the e-mail, it is tried again

// The four settings. None set: null, no sending. Some only: an error, so that a setup left half-done
// is noticed at start.
export function graphConfig(env: Record<string, string | undefined>): GraphConfig | null {
  const config = {} as GraphConfig;
  const missing: string[] = [];
  for (const [key, name] of Object.entries(SETTINGS) as [keyof GraphConfig, string][]) {
    config[key] = env[name]?.trim() ?? "";
    if (!config[key]) missing.push(name);
  }
  if (missing.length === Object.keys(SETTINGS).length) return null;
  if (missing.length) throw new Error(`Microsoft Graph half configured, missing: ${missing.join(", ")}`);
  return config;
}

// The body of POST /users/{from}/sendMail. No copy in the mailbox's Sent Items: the platform keeps
// its own record (notifications, publication recipients), and the shared mailbox stays readable.
export function graphMessage(mail: Mail) {
  return {
    message: {
      subject: mail.subject,
      body: { contentType: "Text", content: mail.text },
      toRecipients: [{ emailAddress: { address: mail.to } }],
    },
    saveToSentItems: false,
  };
}

// Seconds to wait before trying again: Graph's Retry-After, kept between 0 and 30
export function retryDelay(header: string | null): number {
  const seconds = header === null || header.trim() === "" ? NaN : Number(header);
  return Number.isFinite(seconds) ? Math.min(Math.max(seconds, 0), 30) : 5;
}

type Fetch = typeof fetch;
const wait = (seconds: number) => new Promise((resolve) => setTimeout(resolve, seconds * 1000));

export function graphMailer(config: GraphConfig, fetcher: Fetch = fetch, pause: (seconds: number) => Promise<unknown> = wait): Mailer {
  let token: { value: string; expiresAt: number } | null = null;

  // A token lasts about an hour: kept, and asked again a minute before it expires
  async function accessToken(): Promise<string> {
    if (token && token.expiresAt - 60_000 > Date.now()) return token.value;
    const res = await fetcher(`${LOGIN}/${encodeURIComponent(config.tenantId)}/oauth2/v2.0/token`, {
      method: "POST",
      body: new URLSearchParams({
        grant_type: "client_credentials",
        client_id: config.clientId,
        client_secret: config.clientSecret,
        scope: "https://graph.microsoft.com/.default",
      }),
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    const body = (await res.json().catch(() => ({}))) as { access_token?: unknown; expires_in?: unknown; error?: unknown; error_description?: unknown };
    if (!res.ok || typeof body.access_token !== "string") {
      // AADSTS7000215: wrong secret; AADSTS7000222: secret expired; AADSTS700016: unknown client id
      const aadsts = typeof body.error_description === "string" ? body.error_description.match(/AADSTS\d+/)?.[0] : undefined;
      throw new Error(`Microsoft Graph sign-in refused (${[res.status, body.error, aadsts].filter(Boolean).join(" ")})`);
    }
    token = { value: body.access_token, expiresAt: Date.now() + Number(body.expires_in ?? 0) * 1000 };
    return token.value;
  }

  return async (mail) => {
    for (let attempt = 1; ; attempt++) {
      const res = await fetcher(`${GRAPH}/users/${encodeURIComponent(config.from)}/sendMail`, {
        method: "POST",
        headers: { authorization: `Bearer ${await accessToken()}`, "content-type": "application/json" },
        body: JSON.stringify(graphMessage(mail)),
        signal: AbortSignal.timeout(TIMEOUT_MS),
      });
      if (res.status === 202) return;
      const last = attempt >= ATTEMPTS;
      if (res.status === 401 && !last) {
        token = null; // refused before its time (revoked, clock): a new one
        continue;
      }
      if ((res.status === 429 || res.status === 503) && !last) {
        await pause(retryDelay(res.headers.get("retry-after")));
        continue;
      }
      // 403 ErrorAccessDenied: the mailbox is outside the app's Exchange scope, or the role is missing
      const body = (await res.json().catch(() => ({}))) as { error?: { code?: unknown } };
      const code = typeof body.error?.code === "string" ? body.error.code : "";
      throw new Error(`Microsoft Graph refused the e-mail (${[res.status, code].filter(Boolean).join(" ")})`);
    }
  };
}
