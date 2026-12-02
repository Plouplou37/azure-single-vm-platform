import { test } from "node:test";
import assert from "node:assert/strict";
import { graphConfig, graphMailer, graphMessage, retryDelay, type GraphConfig } from "./graph.ts";

const CONFIG: GraphConfig = { tenantId: "tenant", clientId: "client", clientSecret: "s3cret", from: "info@exemple.fr" };
const MAIL = { to: "a@exemple.fr", subject: "Overlook : sujet", text: "Bonjour,\n\nUn lien." };

// A fake Microsoft: answers in turn with the responses given, and keeps the calls
function fakeFetch(...responses: Response[]) {
  const calls: { url: string; init: RequestInit }[] = [];
  const fetcher = (async (url: string | URL | Request, init?: RequestInit) => {
    calls.push({ url: String(url), init: init ?? {} });
    const next = responses.shift();
    if (!next) throw new Error("no response left");
    return next;
  }) as typeof fetch;
  return { fetcher, calls };
}
const json = (status: number, body: unknown, headers: Record<string, string> = {}) =>
  new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json", ...headers } });
const tokenOk = (seconds = 3599) => json(200, { access_token: "tok", expires_in: seconds });
const accepted = () => new Response(null, { status: 202 });
const noPause = async () => {};

test("no setting: no Graph; all four: the config; some only: an error naming the missing ones", () => {
  assert.equal(graphConfig({}), null);
  assert.equal(graphConfig({ GRAPH_TENANT_ID: " ", MAIL_FROM: "" }), null);
  assert.deepEqual(
    graphConfig({ GRAPH_TENANT_ID: "t", GRAPH_CLIENT_ID: "c", GRAPH_CLIENT_SECRET: "s", MAIL_FROM: " info@x.fr " }),
    { tenantId: "t", clientId: "c", clientSecret: "s", from: "info@x.fr" },
  );
  assert.throws(() => graphConfig({ GRAPH_TENANT_ID: "t", GRAPH_CLIENT_ID: "c" }), /missing: GRAPH_CLIENT_SECRET, MAIL_FROM$/);
});

test("the message: plain text, one recipient, no copy in the Sent Items", () => {
  assert.deepEqual(graphMessage(MAIL), {
    message: {
      subject: "Overlook : sujet",
      body: { contentType: "Text", content: "Bonjour,\n\nUn lien." },
      toRecipients: [{ emailAddress: { address: "a@exemple.fr" } }],
    },
    saveToSentItems: false,
  });
});

test("an e-mail: a token with the client secret, then sendMail from MAIL_FROM with that token", async () => {
  const { fetcher, calls } = fakeFetch(tokenOk(), accepted());
  await graphMailer(CONFIG, fetcher, noPause)(MAIL);
  assert.equal(calls.length, 2);
  assert.equal(calls[0]?.url, "https://login.microsoftonline.com/tenant/oauth2/v2.0/token");
  const form = new URLSearchParams(String(calls[0]?.init.body));
  assert.equal(form.get("grant_type"), "client_credentials");
  assert.equal(form.get("client_id"), "client");
  assert.equal(form.get("client_secret"), "s3cret");
  assert.equal(form.get("scope"), "https://graph.microsoft.com/.default");
  assert.equal(calls[1]?.url, "https://graph.microsoft.com/v1.0/users/info%40exemple.fr/sendMail");
  assert.equal((calls[1]?.init.headers as Record<string, string>).authorization, "Bearer tok");
  assert.deepEqual(JSON.parse(String(calls[1]?.init.body)), graphMessage(MAIL));
});

test("the token is kept for the next e-mails, and asked again once it is about to expire", async () => {
  const kept = fakeFetch(tokenOk(), accepted(), accepted());
  const mailer = graphMailer(CONFIG, kept.fetcher, noPause);
  await mailer(MAIL);
  await mailer(MAIL);
  assert.equal(kept.calls.filter((c) => c.url.includes("/token")).length, 1);

  const expiring = fakeFetch(tokenOk(30), accepted(), tokenOk(), accepted()); // under a minute left: a new one
  const other = graphMailer(CONFIG, expiring.fetcher, noPause);
  await other(MAIL);
  await other(MAIL);
  assert.equal(expiring.calls.filter((c) => c.url.includes("/token")).length, 2);
});

test("throttled (429): waits Retry-After and tries again; still throttled after 3 tries: an error", async () => {
  const pauses: number[] = [];
  const pause = async (s: number) => void pauses.push(s);
  const ok = fakeFetch(tokenOk(), json(429, { error: { code: "ApplicationThrottled" } }, { "retry-after": "2" }), accepted());
  await graphMailer(CONFIG, ok.fetcher, pause)(MAIL);
  assert.deepEqual(pauses, [2]);

  const throttled = () => json(429, { error: { code: "ApplicationThrottled" } }, { "retry-after": "1" });
  const ko = fakeFetch(tokenOk(), throttled(), throttled(), throttled());
  await assert.rejects(graphMailer(CONFIG, ko.fetcher, noPause)(MAIL), /\(429 ApplicationThrottled\)$/);
  assert.equal(ko.calls.length, 4);
});

test("a token refused before its time (401): a new token, then the e-mail goes", async () => {
  const { fetcher, calls } = fakeFetch(tokenOk(), json(401, { error: { code: "InvalidAuthenticationToken" } }), tokenOk(), accepted());
  await graphMailer(CONFIG, fetcher, noPause)(MAIL);
  assert.equal(calls.length, 4);
});

test("a mailbox outside the app's scope (403): an error with Microsoft's code, no second try", async () => {
  const { fetcher, calls } = fakeFetch(tokenOk(), json(403, { error: { code: "ErrorAccessDenied", message: "Access is denied." } }));
  await assert.rejects(graphMailer(CONFIG, fetcher, noPause)(MAIL), { message: "Microsoft Graph refused the e-mail (403 ErrorAccessDenied)" });
  assert.equal(calls.length, 2);
});

test("sign-in refused: the AADSTS code in the error, never the secret", async () => {
  const { fetcher } = fakeFetch(
    json(401, { error: "invalid_client", error_description: "AADSTS7000222: The provided client secret keys for app 'client' are expired. Trace ID: x" }),
  );
  await assert.rejects(graphMailer(CONFIG, fetcher, noPause)(MAIL), (err: Error) => {
    assert.equal(err.message, "Microsoft Graph sign-in refused (401 invalid_client AADSTS7000222)");
    assert.ok(!err.message.includes("s3cret"));
    return true;
  });
});

test("Retry-After: seconds kept between 0 and 30, 5 when missing or unreadable", () => {
  assert.equal(retryDelay("3"), 3);
  assert.equal(retryDelay("0"), 0);
  assert.equal(retryDelay("120"), 30);
  assert.equal(retryDelay(null), 5);
  assert.equal(retryDelay(""), 5);
  assert.equal(retryDelay("Wed, 21 Oct 2026 07:28:00 GMT"), 5);
});
