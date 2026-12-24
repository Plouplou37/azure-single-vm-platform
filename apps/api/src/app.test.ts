import { test } from "node:test";
import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { once } from "node:events";
import type { AddressInfo } from "node:net";
import { Readable } from "node:stream";
import { createApp } from "./app.ts";
import type { Db } from "./db.ts";
import type { Mail } from "./mail.ts";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { eicarOnlyScanner } from "./files/scanner.ts";
import { createStorage } from "./files/storage.ts";
import type { Files } from "./routes/documents.ts";
import { archivedName } from "./routes/reference.ts";
import { createSecretBox } from "./security/secretbox.ts";

const publicUrl = "https://platform.test";
const box = createSecretBox(randomBytes(32).toString("hex"));

// A fake database: answers every SELECT with the given rows, every change with "1 row"
function fakeDb(rows: unknown[] = [], fail = false): Db {
  const db: Db = {
    rows: async <T>() => {
      if (fail) throw new Error("down");
      return rows as T[];
    },
    run: async () => 1,
    tx: (work) => work(db),
  };
  return db;
}

// A fake database that answers each SELECT according to its SQL, and records every change
type Query = { sql: string; params: unknown[] };
function scriptedDb(answer: (sql: string, params: unknown[]) => unknown[]): Db & { changes: Query[]; reads: Query[] } {
  const changes: Query[] = [];
  const reads: Query[] = [];
  const db: Db & { changes: Query[]; reads: Query[] } = {
    changes,
    reads,
    rows: async <T>(sql: string, params: unknown[] = []) => {
      reads.push({ sql, params });
      return answer(sql, params) as T[];
    },
    run: async (sql: string, params: unknown[] = []) => {
      changes.push({ sql, params });
      return 1;
    },
    tx: <T>(work: (d: Db) => Promise<T>) => work(db),
  };
  return db;
}
type Role = "admin" | "auditor" | "user";
const sessionRow = (id: number, role: boolean | Role, organisationId: number | null = 3, canPublish = false) => {
  const r: Role = role === true ? "admin" : role === false ? "user" : role;
  return {
    id,
    email: `u${id}@b.fr`,
    name: "",
    is_admin: r === "admin" ? 1 : 0,
    is_auditor: r === "auditor" ? 1 : 0,
    organisation_id: organisationId,
    can_publish: canPublish ? 1 : 0,
    stale: 0,
  };
};
const isSessionQuery = (sql: string) => sql.includes("FROM sessions s JOIN users u");
const audited = (db: { changes: Query[] }) =>
  db.changes.filter((c) => c.sql.includes("INSERT INTO audit_log")).map((c) => c.params[2]); // the action

// Starts the API on a free port, sends the requests, stops it
async function session(db: Db | null, run: (call: (path: string, init?: RequestInit) => Promise<Answer>) => Promise<void>, files: Files | null = null) {
  const server = createApp({ db, box, mailer: null, publicUrl, files }).listen(0);
  await once(server, "listening");
  const { port } = server.address() as AddressInfo;
  try {
    await run(async (path, init = {}) => {
      const res = await fetch(`http://127.0.0.1:${port}${path}`, { redirect: "manual", ...init });
      const json = res.headers.get("content-type")?.includes("application/json"); // redirects answer in plain text
      return { status: res.status, headers: res.headers, body: json ? await res.json() : await res.text() };
    });
  } finally {
    server.close();
  }
}
type Answer = { status: number; headers: Headers; body: any };
const call = async (db: Db | null, path: string, init?: RequestInit, files: Files | null = null) => {
  let answer: Answer | undefined;
  await session(
    db,
    async (c) => {
      answer = await c(path, init);
    },
    files,
  );
  return answer!;
};
const post = (body: unknown, extra: Record<string, string> = {}): RequestInit => ({
  method: "POST",
  headers: { "content-type": "application/json", origin: publicUrl, ...extra },
  body: JSON.stringify(body),
});

// --- Health

test("health without a database", async () => {
  const res = await call(null, "/api/health");
  assert.deepEqual([res.status, res.body], [200, { status: "ok", database: "not_configured" }]);
});

test("health with a reachable database", async () => {
  const res = await call(fakeDb([{ 1: 1 }]), "/api/health");
  assert.deepEqual([res.status, res.body], [200, { status: "ok", database: "ok" }]);
});

test("health with the database down answers 503", async () => {
  const res = await call(fakeDb([], true), "/api/health");
  assert.equal(res.status, 503);
});

test("unknown route answers 404 in JSON", async () => {
  const res = await call(null, "/api/nothing-here");
  assert.deepEqual([res.status, res.body], [404, { error: "not_found" }]);
});

// --- Session

test("/api/me without a session answers 401", async () => {
  assert.equal((await call(fakeDb(), "/api/me")).status, 401);
});

test("/api/me with an unknown session answers 401", async () => {
  assert.equal((await call(fakeDb([]), "/api/me", { headers: { cookie: "__Host-session=forged" } })).status, 401);
});

test("/api/me with a valid session returns the user", async () => {
  const row = { id: 7, email: "a@b.fr", name: "Anne", is_admin: 1, is_auditor: 0, organisation_id: 3, can_publish: 0, stale: 0 };
  const res = await call(fakeDb([row]), "/api/me", { headers: { cookie: "other=1; __Host-session=abc" } });
  assert.deepEqual(res.body, {
    id: 7,
    email: "a@b.fr",
    name: "Anne",
    isAdmin: true,
    isAuditor: false,
    organisationId: 3,
    canPublish: false,
  });
});

// --- Requests from other sites

test("a POST from another site is refused", async () => {
  const res = await call(fakeDb(), "/api/auth/login", post({}, { origin: "https://evil.test" }));
  assert.equal(res.status, 403);
});

test("a POST without Origin is refused", async () => {
  const res = await call(fakeDb(), "/api/auth/logout", { method: "POST" });
  assert.equal(res.status, 403);
});

test("an image, frame, style or script pointing at the API, or a request from another host of the site, is refused first", async () => {
  for (const destination of ["image", "iframe", "style", "script"]) {
    const db = scriptedDb((sql) => (isSessionQuery(sql) ? [sessionRow(7, "auditor")] : []));
    const res = await call(db, "/api/requests/8", { headers: { cookie: "__Host-session=abc", "sec-fetch-dest": destination } });
    assert.deepEqual([res.status, res.body], [403, { error: "bad_destination" }]);
    assert.deepEqual([db.reads, db.changes], [[], []]); // no session read, no audit row (auditor.viewed included)
  }
  // A fetch from another host of the same site (another tenant under cloudapp.azure.com)
  const sameSite = await call(fakeDb(), "/api/requests/8", { headers: { "sec-fetch-dest": "empty", "sec-fetch-site": "same-site" } });
  assert.deepEqual([sameSite.status, sameSite.body], [403, { error: "bad_destination" }]);
  // The pages' own calls: fetch ("empty"), links and downloads ("document"), from our pages or from
  // a link elsewhere, and server components (no header)
  const pageCalls: Record<string, string>[] = [
    { "sec-fetch-dest": "empty", "sec-fetch-site": "same-origin" },
    { "sec-fetch-dest": "document", "sec-fetch-site": "cross-site" },
    { "sec-fetch-dest": "document", "sec-fetch-site": "none" },
    {},
  ];
  for (const headers of pageCalls) {
    assert.equal((await call(fakeDb([{ 1: 1 }]), "/api/health", { headers })).status, 200);
  }
});

// --- Sign-in

test("unknown e-mail: the same answer as a wrong password", async () => {
  const res = await call(fakeDb([]), "/api/auth/login", post({ email: "nobody@x.fr", password: "whatever-password" }));
  assert.deepEqual([res.status, res.body], [401, { error: "invalid_credentials" }]);
});

test("account not activated yet: refused", async () => {
  const row = { id: 1, password_hash: null, active: 1, has_totp: 0, locked: 0 };
  const res = await call(fakeDb([row]), "/api/auth/login", post({ email: "a@b.fr", password: "whatever-password" }));
  assert.equal(res.status, 401);
});

test("code step without the password step: sign in again", async () => {
  const res = await call(fakeDb([]), "/api/auth/code", post({ code: "123456" }));
  assert.deepEqual([res.status, res.body], [401, { error: "sign_in_again" }]);
});

test("sign-out clears the cookie", async () => {
  const res = await call(fakeDb(), "/api/auth/logout", { method: "POST", headers: { origin: publicUrl, cookie: "__Host-session=abc" } });
  assert.equal(res.status, 303);
  assert.match(res.headers.get("set-cookie") ?? "", /__Host-session=;/);
});

test("more than 20 attempts in 15 minutes from one address are refused", async () => {
  await session(fakeDb([]), async (c) => {
    for (let i = 0; i < 20; i++) await c("/api/auth/code", post({ code: "000000" }));
    const res = await c("/api/auth/code", post({ code: "000000" }));
    assert.deepEqual([res.status, res.body], [429, { error: "too_many_requests" }]);
  });
});

// --- Activation and forgotten password

test("unknown or used activation link: 404", async () => {
  const res = await call(fakeDb([]), "/api/account/activation?token=nope");
  assert.deepEqual([res.status, res.body], [404, { error: "invalid_link" }]);
});

test("forgotten password: same answer whether the address exists or not", async () => {
  const unknown = await call(fakeDb([]), "/api/account/forgot", post({ email: "nobody@x.fr" }));
  assert.equal(unknown.status, 204);
});

test("forgotten password: answered at once; the link then goes to the account's own address, not to the one typed", async () => {
  // The database ignores accents: "düpont" typed finds the account "dupont"
  const db = scriptedDb((sql) => (sql.startsWith("SELECT id, email FROM users WHERE email = ?") ? [{ id: 7, email: "jean@cabinet-dupont.fr" }] : []));
  const sent: Mail[] = [];
  let delivered = () => {};
  const done = new Promise<void>((resolve) => (delivered = resolve));
  // A slow mail service (Graph, with its retries): the answer does not wait for it
  const slow = async (mail: Mail) => {
    await new Promise((resolve) => setTimeout(resolve, 1000));
    sent.push(mail);
    delivered();
  };
  const server = createApp({ db, box, mailer: slow, publicUrl }).listen(0);
  await once(server, "listening");
  try {
    const { port } = server.address() as AddressInfo;
    const started = Date.now();
    const res = await fetch(`http://127.0.0.1:${port}/api/account/forgot`, post({ email: "Jean@Cabinet-Düpont.fr" }));
    assert.equal(res.status, 204);
    assert.ok(Date.now() - started < 500, "the answer came before the e-mail was sent");
    await done;
  } finally {
    server.close();
  }
  assert.deepEqual(
    sent.map((m) => m.to),
    ["jean@cabinet-dupont.fr"],
  );
  const entry = db.changes.find((c) => c.params[2] === "user.password_reset_requested")!;
  assert.equal(entry.params[1], "jean@cabinet-dupont.fr"); // the actor's e-mail in the audit trail
});

test("forgotten password: a mail service that fails changes nothing to the answer", async () => {
  const db = scriptedDb((sql) => (sql.startsWith("SELECT id, email FROM users WHERE email = ?") ? [{ id: 7, email: "a@b.fr" }] : []));
  const failing = async () => {
    throw new Error("Graph refused");
  };
  const server = createApp({ db, box, mailer: failing, publicUrl }).listen(0);
  await once(server, "listening");
  try {
    const { port } = server.address() as AddressInfo;
    const res = await fetch(`http://127.0.0.1:${port}/api/account/forgot`, post({ email: "a@b.fr" }));
    assert.equal(res.status, 204);
  } finally {
    server.close();
  }
});

// --- Administration: checked by the API on every request

const signedIn = (isAdmin: boolean) => fakeDb([{ id: 7, email: "a@b.fr", name: "Anne", is_admin: isAdmin ? 1 : 0, can_publish: 0, stale: 0 }]);
const asUser = { cookie: "__Host-session=abc" };

test("administration without a session: 401", async () => {
  assert.equal((await call(fakeDb(), "/api/admin/users")).status, 401);
});

test("administration as a plain user: 403", async () => {
  const res = await call(signedIn(false), "/api/admin/users", { headers: asUser });
  assert.deepEqual([res.status, res.body], [403, { error: "admin_only" }]);
});

test("administration as an administrator: the list of accounts", async () => {
  const res = await call(signedIn(true), "/api/admin/users", { headers: asUser });
  assert.equal(res.status, 200);
  assert.ok(Array.isArray(res.body));
});

test("creating an account with an invalid e-mail: 400", async () => {
  const res = await call(signedIn(true), "/api/admin/users", post({ email: "not-an-email", role: "user" }, asUser));
  assert.deepEqual([res.status, res.body], [400, { error: "invalid_email" }]);
});

test("an administrator cannot deactivate their own account, nor give themselves the right to publish", async () => {
  const res = await call(signedIn(true), "/api/admin/users/7/active", post({ active: false }, asUser));
  assert.deepEqual([res.status, res.body], [400, { error: "not_on_yourself" }]);
  const publish = await call(signedIn(true), "/api/admin/users/7/can-publish", post({ canPublish: true }, asUser));
  assert.deepEqual([publish.status, publish.body], [400, { error: "not_on_yourself" }]);
});

// --- The three types of account: administrator and auditor without organisation, user always in one

test("a user account needs an organisation; an administrator or an auditor has none", async () => {
  const create = (body: Record<string, unknown>) => call(signedIn(true), "/api/admin/users", post({ email: "paul@cabinet.fr", ...body }, asUser));
  assert.deepEqual((await create({ role: "user" })).body, { error: "organisation_required" });
  assert.deepEqual((await create({ role: "user", organisationId: null })).body, { error: "organisation_required" });
  assert.deepEqual((await create({ role: "admin", organisationId: 3 })).body, { error: "organisation_not_allowed" });
  assert.deepEqual((await create({ role: "auditor", organisationId: 3 })).body, { error: "organisation_not_allowed" });
});

test("creating a user in an organisation", async () => {
  let created = false;
  const db = scriptedDb((sql) => {
    if (isSessionQuery(sql)) return [sessionRow(7, true)];
    if (sql.startsWith("SELECT id FROM organisations WHERE id")) return [{ id: 3 }];
    if (sql === "SELECT id FROM users WHERE email = ?") return created ? [{ id: 21 }] : [];
    return [];
  });
  const run = db.run;
  db.run = async (sql, params) => {
    if (sql.startsWith("INSERT INTO users")) created = true;
    return run(sql, params);
  };
  const res = await call(db, "/api/admin/users", post({ email: "Paul@Cabinet.fr", name: "Paul", role: "user", organisationId: 3 }, asUser));
  assert.equal(res.status, 201);
  assert.deepEqual(db.changes.find((c) => c.sql.startsWith("INSERT INTO users"))!.params, ["paul@cabinet.fr", "Paul", false, false, 3]);
});

// Account 21: a user of organisation 3 (or an administrator, with `role`)
const accountDb = (role: "user" | "admin" = "user") =>
  scriptedDb((sql) => {
    if (isSessionQuery(sql)) return [sessionRow(7, true)];
    if (sql.startsWith("SELECT id FROM organisations WHERE id")) return [{ id: 4 }];
    if (sql.startsWith("SELECT organisation_id, is_admin, is_auditor, can_publish FROM users")) {
      return [{ organisation_id: role === "user" ? 3 : null, is_admin: role === "admin" ? 1 : 0, is_auditor: 0, can_publish: 1 }];
    }
    return [];
  });

test("moving a user to another organisation: they leave its funds, and « Peut publier »", async () => {
  const db = accountDb();
  const res = await call(db, "/api/admin/users/21/organisation", post({ organisationId: 4 }, asUser));
  assert.equal(res.status, 204);
  assert.deepEqual(db.changes.find((c) => c.sql.startsWith("UPDATE users"))!, {
    sql: "UPDATE users SET organisation_id = ?, can_publish = FALSE WHERE id = ?",
    params: [4, 21],
  });
  const ended = db.changes.find((c) => c.sql.startsWith("UPDATE range_access SET ends_on"))!;
  assert.match(ended.sql, /WHERE user_id = \? AND \(range_access\.ends_on IS NULL OR range_access\.ends_on >= '\d{4}-\d{2}-\d{2}'\)/);
  assert.deepEqual(ended.params.slice(1), [7, 21]); // ended by the administrator, for account 21
  const entry = db.changes.find((c) => c.params[2] === "user.organisation_changed")!;
  assert.deepEqual(JSON.parse(String(entry.params[6])), { before: 3, after: 4, accessesEnded: 1, publishRemoved: true });
});

test("before moving a fund: the conseils it shares with other funds", async () => {
  const db = scriptedDb((sql) => (isSessionQuery(sql) ? [sessionRow(7, true)] : sql.includes("FROM request_funds rf") ? [{ n: "2" }] : []));
  const res = await call(db, "/api/admin/funds/5/shared-requests", { headers: asUser });
  assert.deepEqual([res.status, res.body], [200, { count: 2 }]);
  assert.deepEqual(db.reads.find((r) => r.sql.includes("FROM request_funds rf"))!.params, [5, 5]);
});

test("a user is never without organisation; an administrator never in one", async () => {
  const none = await call(accountDb(), "/api/admin/users/21/organisation", post({ organisationId: null }, asUser));
  assert.deepEqual([none.status, none.body], [400, { error: "organisation_required" }]);
  const admin = accountDb("admin");
  const moved = await call(admin, "/api/admin/users/21/organisation", post({ organisationId: 4 }, asUser));
  assert.deepEqual([moved.status, moved.body], [400, { error: "organisation_not_allowed" }]);
  assert.ok(!admin.changes.some((c) => c.sql.startsWith("UPDATE users")));
});

test("deactivating an account signs it out, takes it off its funds, and is recorded in the audit trail", async () => {
  const db = scriptedDb((sql) => (isSessionQuery(sql) ? [sessionRow(7, true)] : []));
  const res = await call(db, "/api/admin/users/9/active", post({ active: false }, asUser));
  assert.equal(res.status, 204);
  assert.ok(db.changes.some((c) => c.sql.startsWith("DELETE FROM sessions WHERE user_id") && c.params[0] === 9));
  // Its pending activation or reset link stops working: a reactivation would revive it otherwise
  assert.ok(db.changes.some((c) => c.sql.startsWith("UPDATE account_tokens SET used_at") && c.params[0] === 9));
  const ended = db.changes.find((c) => c.sql.startsWith("UPDATE range_access SET ends_on"))!;
  assert.deepEqual(ended.params.slice(1), [7, 9]); // ended by the administrator, for account 9 (its lead stars with it)
  assert.deepEqual(audited(db), ["user.deactivated"]);
  const entry = db.changes.find((c) => c.params[2] === "user.deactivated")!;
  assert.deepEqual(JSON.parse(String(entry.params[6])), { accessesEnded: 1 });

  const back = scriptedDb((sql) => (isSessionQuery(sql) ? [sessionRow(7, true)] : []));
  assert.equal((await call(back, "/api/admin/users/9/active", post({ active: true }, asUser))).status, 204);
  assert.ok(!back.changes.some((c) => c.sql.startsWith("UPDATE range_access")), "reactivated: follows nothing until ticked again");
});

// --- Funds: a user sees only the funds they are a member of

// A signed-in user, and fund 5 (range 2) as the database knows it for them (side null: not
// following its range)
const fundDb = (isAdmin: boolean, fund: { side: string | null; active: number } | null) =>
  scriptedDb((sql) => {
    if (isSessionQuery(sql)) return [sessionRow(7, isAdmin)];
    if (sql.includes("FROM funds f LEFT JOIN fund_ranges")) return fund ? [{ id: 5, name: "Fonds A", range_id: 2, range_name: "Gamme A", ...fund }] : [];
    return [];
  });

test("funds without a session: 401", async () => {
  assert.equal((await call(fakeDb(), "/api/funds")).status, 401);
});

test("a fund the user is not a member of answers 404, like a fund that does not exist", async () => {
  const notMember = await call(fundDb(false, { side: null, active: 1 }), "/api/funds/5", { headers: asUser });
  const missing = await call(fundDb(false, null), "/api/funds/5", { headers: asUser });
  assert.deepEqual([notMember.status, notMember.body], [404, { error: "not_found" }]);
  assert.deepEqual([missing.status, missing.body], [404, { error: "not_found" }]);
});

test("a member sees the fund, its range and their side", async () => {
  const db = fundDb(false, { side: "adviser", active: 1 });
  const res = await call(db, "/api/funds/5", { headers: asUser });
  assert.equal(res.status, 200);
  assert.deepEqual([res.body.id, res.body.range, res.body.side], [5, { id: 2, name: "Gamme A" }, "adviser"]);
  const access = db.reads.find((q) => q.sql.includes("FROM funds f LEFT JOIN fund_ranges"))!;
  assert.match(access.sql, /LEFT JOIN range_access fa ON fa\.range_id = f\.range_id AND fa\.user_id = \?/); // following its range
});

test("a deactivated fund is hidden from its members, not from administrators", async () => {
  const member = await call(fundDb(false, { side: "manager", active: 0 }), "/api/funds/5", { headers: asUser });
  const admin = await call(fundDb(true, { side: null, active: 0 }), "/api/funds/5", { headers: asUser });
  assert.equal(member.status, 404);
  assert.deepEqual([admin.status, admin.body.side], [200, null]);
});

test("the list of funds is filtered on the ranges the user follows", async () => {
  const db = fundDb(false, { side: "adviser", active: 1 });
  await call(db, "/api/funds", { headers: asUser });
  const list = db.reads.find((q) => q.sql.includes("ORDER BY f.active DESC"))!;
  assert.match(list.sql, /IN \(SELECT f\.id FROM funds f JOIN range_access fa ON fa\.range_id = f\.range_id/);
  assert.deepEqual(list.params, [7, 7]);
});

test("the home page's figures cover the funds the user follows, through the access rule", async () => {
  const db = scriptedDb((sql) => {
    if (isSessionQuery(sql)) return [sessionRow(7, false)];
    if (sql.includes("GROUP BY f.id, f.name, fa.side"))
      return [{ id: 5, name: "Fonds A", side: "manager", sent: "4", accepted: "2", refused: "1", open_requests: "1", last_sent_at: new Date("2026-11-02T09:00:00Z") }];
    return [];
  });
  const res = await call(db, "/api/funds/activity", { headers: asUser });
  assert.equal(res.status, 200);
  assert.deepEqual(res.body, [
    { id: 5, name: "Fonds A", side: "manager", sent: 4, accepted: 2, refused: 1, openRequests: 1, lastSentAt: "2026-11-02T09:00:00.000Z" },
  ]);
  const query = db.reads.find((q) => q.sql.includes("GROUP BY f.id, f.name, fa.side"))!;
  assert.match(query.sql, /JOIN range_access fa ON fa\.range_id = f\.range_id AND fa\.user_id = \?/);
  assert.match(query.sql, /f\.id IN \(SELECT f\.id FROM funds f JOIN range_access fa ON fa\.range_id = f\.range_id/);
  // Accepted and refused once the closure is validated only, not while it waits for the adviser
  assert.match(query.sql, /r\.status = 'closed' AND r\.outcome IN \('followed', 'partly_followed'\)/);
  assert.match(query.sql, /r\.status = 'closed' AND r\.outcome = 'not_followed'/);
  assert.deepEqual(query.params, [7, 7]);
});

test("the last publication of each category goes through the publications' visibility rule", async () => {
  const db = scriptedDb((sql) => {
    if (isSessionQuery(sql)) return [sessionRow(7, false)];
    if (sql.includes("PARTITION BY p.category"))
      return [{ id: 31, category: "investment_letter", title: "Lettre d'octobre", published_at: new Date("2026-10-05T08:00:00Z"), last_year: "3" }];
    return [];
  });
  const res = await call(db, "/api/publications/latest", { headers: asUser });
  assert.equal(res.status, 200);
  assert.deepEqual(res.body, [
    { category: "investment_letter", last: { id: 31, title: "Lettre d'octobre", publishedAt: "2026-10-05T08:00:00.000Z" }, lastYear: 3 },
  ]);
  const query = db.reads.find((q) => q.sql.includes("PARTITION BY p.category"))!;
  assert.match(query.sql, /p\.status = 'published' AND \(p\.author_id = \?/);
});

test("the list of conseils takes a page size of at most 50", async () => {
  const db = scriptedDb((sql) => (isSessionQuery(sql) ? [sessionRow(7, false)] : []));
  assert.equal((await call(db, "/api/requests?status=closed&limit=5", { headers: asUser })).status, 200);
  assert.match(db.reads.find((q) => q.sql.includes("FROM requests r"))!.sql, /LIMIT 6 OFFSET 0/);
  assert.equal((await call(db, "/api/requests?limit=51", { headers: asUser })).status, 400);
  assert.equal((await call(db, "/api/requests?limit=0", { headers: asUser })).status, 400);
});

test("a fund id that is not a number answers 404", async () => {
  assert.equal((await call(fundDb(false, null), "/api/funds/5%20OR%201=1", { headers: asUser })).status, 404);
});

test("a fund's documents: its conseils' attachments (those about several funds too), for its members only", async () => {
  const outsider = fundDb(false, { side: null, active: 1 });
  assert.equal((await call(outsider, "/api/funds/5/documents", { headers: asUser })).status, 404);
  assert.deepEqual(denials(outsider), ["not_a_member"]);

  const member = fundDb(false, { side: "adviser", active: 1 });
  const res = await call(member, "/api/funds/5/documents", { headers: asUser });
  assert.deepEqual([res.status, res.body], [200, { rows: [], more: false }]);
  const list = member.reads.find((q) => q.sql.includes("FROM documents d JOIN requests r"))!;
  assert.match(list.sql, /JOIN request_funds rf ON rf\.request_id = r\.id\s+WHERE rf\.fund_id = \?/);
  assert.deepEqual(list.params, [5]);
});

// --- Fund profile and contacts, in the administration

// An administrator (account 7, or `role`); fund 5 with share class 31 (A) and contact 21
const profileDb = (role: Role = "admin") =>
  scriptedDb((sql) => {
    if (isSessionQuery(sql)) return [sessionRow(7, role)];
    if (sql.startsWith("SELECT id FROM funds")) return [{ id: 5 }];
    if (sql.startsWith("SELECT LAST_INSERT_ID()")) return [{ id: 21 }];
    if (sql.startsWith("SELECT name, role, email, phone FROM fund_contacts")) return [{ name: "Marie", role: null, email: null, phone: null }];
    if (sql.startsWith("SELECT id, name, isin, bloomberg_ticker, currency, active FROM fund_share_classes WHERE id = ?")) {
      return [{ id: 31, name: "A", isin: "FR0010148007", bloomberg_ticker: null, currency: "EUR", active: 1 }];
    }
    return [];
  });

// Range 5 managed by organisation 2: Paul (9) and Julien (12) follow it on the manager side, Julien leads it.
// `more`: other people following it (a deactivated account, for instance).
type LeadRow = { id: number; user_id: number; is_lead: number; email: string; organisation_id: number; active: number };
const leadsDb = (more: LeadRow[] = []) =>
  scriptedDb((sql) => {
    if (isSessionQuery(sql)) return [sessionRow(7, "admin")];
    if (sql.startsWith("SELECT ra.id, ra.user_id, ra.is_lead, u.email, u.active FROM range_access ra")) {
      return [
        { id: 40, user_id: 9, is_lead: 0, email: "paul@sgp.fr", organisation_id: 2, active: 1 },
        { id: 41, user_id: 12, is_lead: 1, email: "julien@sgp.fr", organisation_id: 2, active: 1 },
        ...more,
      ];
    }
    return [];
  });

test("a range's lead managers: two at most, among the people following it on the manager side", async () => {
  const db = leadsDb();
  const res = await call(db, "/api/admin/ranges/5/leads", post({ userIds: [9] }, asUser));
  assert.equal(res.status, 204);
  const read = db.reads.find((q) => q.sql.startsWith("SELECT ra.id, ra.user_id, ra.is_lead"))!;
  assert.match(read.sql, /ra\.range_id = \? AND ra\.side = 'manager' AND \(ra\.starts_on <= /);
  assert.deepEqual(read.params, [5]);
  assert.deepEqual(db.changes.find((c) => c.sql.startsWith("UPDATE range_access SET is_lead = TRUE"))!.params, [40]);
  assert.ok(db.changes.some((c) => c.sql.startsWith("UPDATE range_access SET is_lead = FALSE WHERE range_id = ?") && c.params[0] === 5));
  const entry = db.changes.find((c) => c.params[2] === "range.leads_changed")!;
  assert.deepEqual(JSON.parse(String(entry.params[6])), { before: ["julien@sgp.fr"], after: ["paul@sgp.fr"] });

  const same = leadsDb();
  assert.equal((await call(same, "/api/admin/ranges/5/leads", post({ userIds: [12] }, asUser))).status, 204);
  assert.ok(!same.changes.some((c) => c.sql.startsWith("UPDATE range_access")), "nothing to change");
  assert.deepEqual((await call(leadsDb(), "/api/admin/ranges/5/leads", post({ userIds: [99] }, asUser))).body, { error: "invalid_lead_manager" });
  assert.deepEqual((await call(leadsDb(), "/api/admin/ranges/5/leads", post({ userIds: [9, 12, 15] }, asUser))).body, { error: "too_many_leads" });
});

test("a deactivated account's star can be removed, but a deactivated account gets none", async () => {
  const luc: LeadRow = { id: 42, user_id: 14, is_lead: 1, email: "luc@sgp.fr", organisation_id: 2, active: 0 };
  const db = leadsDb([luc]);
  assert.equal((await call(db, "/api/admin/ranges/5/leads", post({ userIds: [12] }, asUser))).status, 204);
  assert.ok(db.changes.some((c) => c.sql.startsWith("UPDATE range_access SET is_lead = FALSE WHERE range_id = ?")), "the stars are taken off");
  assert.deepEqual(db.changes.find((c) => c.sql.startsWith("UPDATE range_access SET is_lead = TRUE"))!.params, [41]);
  const entry = db.changes.find((c) => c.params[2] === "range.leads_changed")!;
  assert.deepEqual(JSON.parse(String(entry.params[6])), { before: ["julien@sgp.fr", "luc@sgp.fr"], after: ["julien@sgp.fr"] });

  const res = await call(leadsDb([{ ...luc, is_lead: 0 }]), "/api/admin/ranges/5/leads", post({ userIds: [12, 14] }, asUser));
  assert.deepEqual([res.status, res.body], [400, { error: "invalid_lead_manager" }]);
});

test("a fund's share classes: added and changed by an administrator, each recorded", async () => {
  const db = profileDb();
  const body = { name: "A", isin: "fr0010148007", bloombergTicker: "SANMAXA FP Equity", currency: "eur" };
  const added = await call(db, "/api/admin/funds/5/share-classes", post(body, asUser));
  assert.deepEqual([added.status, added.body], [201, { id: 21 }]);
  assert.deepEqual(db.changes.find((c) => c.sql.startsWith("INSERT INTO fund_share_classes"))!.params, [5, "A", "FR0010148007", "SANMAXA FP Equity", "EUR", true]);

  assert.equal((await call(db, "/api/admin/funds/5/share-classes/31", post({ ...body, active: false }, asUser))).status, 204);
  assert.deepEqual(db.changes.find((c) => c.sql.startsWith("UPDATE fund_share_classes"))!.params, ["A", "FR0010148007", "SANMAXA FP Equity", "EUR", false, 31]);
  assert.deepEqual(audited(db), ["fund.share_class_added", "fund.share_class_updated"]);
  const entry = db.changes.find((c) => c.params[2] === "fund.share_class_updated")!;
  assert.deepEqual(JSON.parse(String(entry.params[6])), {
    before: { name: "A", isin: "FR0010148007", bloombergTicker: null, currency: "EUR", active: true },
    after: { name: "A", isin: "FR0010148007", bloombergTicker: "SANMAXA FP Equity", currency: "EUR", active: false },
  });

  const bad = await call(profileDb(), "/api/admin/funds/5/share-classes", post({ ...body, isin: "FR0010148008" }, asUser));
  assert.deepEqual([bad.status, bad.body], [400, { error: "invalid_isin" }]);
  const missing = scriptedDb((sql) => (isSessionQuery(sql) ? [sessionRow(7, "admin")] : []));
  assert.equal((await call(missing, "/api/admin/funds/5/share-classes/99", post(body, asUser))).status, 404);
  assert.ok(!missing.changes.some((c) => c.sql.startsWith("UPDATE fund_share_classes")));
});

test("a share class: an ISIN used elsewhere, or a name used in the fund, is refused (409)", async () => {
  const taken = (key: string) => {
    const db = profileDb();
    db.run = async (sql: string) => {
      if (sql.startsWith("INSERT INTO fund_share_classes")) {
        throw Object.assign(new Error(`Duplicate entry 'x' for key 'fund_share_classes.${key}'`), { code: "ER_DUP_ENTRY" });
      }
      return 1;
    };
    return db;
  };
  const body = post({ name: "A", isin: "FR0010148007", currency: "EUR" }, asUser);
  const isin = await call(taken("fund_share_classes_isin"), "/api/admin/funds/5/share-classes", body);
  assert.deepEqual([isin.status, isin.body], [409, { error: "isin_taken" }]);
  const name = await call(taken("fund_share_classes_name"), "/api/admin/funds/5/share-classes", body);
  assert.deepEqual([name.status, name.body], [409, { error: "share_class_name_taken" }]);
});

test("a fund's contacts: added, changed and removed by an administrator, each recorded", async () => {
  const db = profileDb();
  const added = await call(db, "/api/admin/funds/5/contacts", post({ name: "Marie Dupont", role: "Dépositaire", email: "marie@banque.fr" }, asUser));
  assert.deepEqual([added.status, added.body], [201, { id: 21 }]);
  assert.deepEqual(db.changes.find((c) => c.sql.startsWith("INSERT INTO fund_contacts"))!.params, [5, "Marie Dupont", "Dépositaire", "marie@banque.fr", null]);
  assert.equal((await call(db, "/api/admin/funds/5/contacts/21", post({ name: "Marie Durand" }, asUser))).status, 204);
  assert.equal((await call(db, "/api/admin/funds/5/contacts/21/delete", post({}, asUser))).status, 204);
  assert.deepEqual(audited(db), ["fund.contact_added", "fund.contact_updated", "fund.contact_removed"]);

  const bad = await call(profileDb(), "/api/admin/funds/5/contacts", post({ name: "Marie", email: "marie" }, asUser));
  assert.deepEqual([bad.status, bad.body], [400, { error: "invalid_email" }]);
});

test("the map of access: refused to plain users, read by auditors, accesses in force or starting later", async () => {
  const user = profileDb("user");
  assert.equal((await call(user, "/api/admin/access-map", { headers: asUser })).status, 403);
  assert.deepEqual(denials(user), ["admin_only"]);

  const auditor = scriptedDb((sql) => {
    if (isSessionQuery(sql)) return [sessionRow(7, "auditor")];
    if (sql.startsWith("SELECT id, name FROM fund_ranges")) return [{ id: 2, name: "Gamme A" }];
    if (sql.startsWith("SELECT id, name, active, range_id FROM funds")) return [{ id: 5, name: "Fonds A", active: 1, range_id: 2 }];
    if (sql.startsWith("SELECT fund_id, isin FROM fund_share_classes")) return [{ fund_id: 5, isin: "FR0010148007" }];
    if (sql.startsWith("SELECT range_id, organisation_id, side FROM range_organisations")) return [{ range_id: 2, organisation_id: 2, side: "manager" }];
    if (sql.includes("FROM range_access ra")) return [{ id: 40, range_id: 2, user_id: 9, side: "manager", is_lead: 1 }];
    return [];
  });
  const res = await call(auditor, "/api/admin/access-map", { headers: asUser });
  assert.equal(res.status, 200);
  assert.deepEqual(res.body.ranges, [{ id: 2, name: "Gamme A" }]);
  assert.deepEqual(res.body.funds, [{ id: 5, name: "Fonds A", active: true, rangeId: 2, isins: ["FR0010148007"] }]);
  assert.deepEqual(res.body.links, [{ rangeId: 2, organisationId: 2, side: "manager" }]);
  assert.deepEqual(res.body.accesses, [{ accessId: 40, rangeId: 2, userId: 9, side: "manager", lead: true }]);
  const accesses = auditor.reads.find((q) => q.sql.includes("FROM range_access ra"))!;
  assert.match(accesses.sql, /WHERE \(ra\.ends_on IS NULL OR ra\.ends_on >= '\d{4}-\d{2}-\d{2}'\)/);
  assert.ok(auditor.changes.some((c) => c.params[2] === "auditor.viewed"));
});

test("a fund's profile and contacts are refused to plain users, and to auditors", async () => {
  const user = profileDb("user");
  assert.equal((await call(user, "/api/admin/ranges/5/leads", post({ userIds: [9] }, asUser))).status, 403);
  assert.equal((await call(user, "/api/admin/funds/5/share-classes", post({ name: "A", isin: "FR0010148007", currency: "EUR" }, asUser))).status, 403);
  assert.deepEqual(denials(user), ["admin_only", "admin_only"]);
  const auditor = profileDb("auditor");
  assert.deepEqual((await call(auditor, "/api/admin/funds/5/contacts", post({ name: "Marie" }, asUser))).body, { error: "read_only" });
  assert.ok(!user.changes.some((c) => c.sql.startsWith("UPDATE funds") || c.sql.startsWith("INSERT INTO fund_share_classes")));
  assert.ok(!auditor.changes.some((c) => c.sql.startsWith("INSERT INTO fund_contacts")));
});

// --- Reference data and audit trail: administrators only

test("reference data and the audit trail are refused to plain users", async () => {
  for (const path of ["/api/admin/funds", "/api/admin/organisations", "/api/admin/audit", "/api/admin/audit.csv", "/api/admin/setup"]) {
    const res = await call(signedIn(false), path, { headers: asUser });
    assert.equal(res.status, 403, path);
  }
  const res = await call(signedIn(false), "/api/admin/ranges/5/followers", post({ userId: 7 }, asUser));
  assert.equal(res.status, 403);
});

test("what is left to set up: ranges, funds in no range, accounts not activated", async () => {
  const db = scriptedDb((sql) => {
    if (isSessionQuery(sql)) return [sessionRow(7, true)];
    if (sql.includes("ra.is_lead")) return [{ id: 1, name: "Gamme A" }];
    if (sql.includes("AS range_name")) return [{ range_id: 1, range_name: "Gamme A", organisation_id: 4, organisation_name: "Cabinet Martin", side: "adviser" }];
    if (sql.includes("NOT EXISTS (SELECT 1 FROM range_organisations")) return [{ id: 2, name: "Gamme B" }];
    if (sql.includes("f.range_id IS NULL")) return [{ id: 3, name: "Fonds C" }];
    if (sql.includes("FROM account_tokens t")) {
      return [{ id: 9, email: "jean@martin.fr", name: "Jean", organisation: "Cabinet Martin", created_at: new Date("2026-11-02T09:00:00Z"), link_expired: 1 }];
    }
    return [];
  });
  const res = await call(db, "/api/admin/setup", { headers: asUser });
  assert.equal(res.status, 200);
  assert.deepEqual(res.body, {
    ranges: [
      { id: 1, name: "Gamme A", noManager: false, noLead: true, unfollowed: [{ id: 4, name: "Cabinet Martin", side: "adviser" }] },
      { id: 2, name: "Gamme B", noManager: true, noLead: false, unfollowed: [] },
    ],
    fundsWithoutRange: [{ id: 3, name: "Fonds C" }],
    accounts: [{ id: 9, email: "jean@martin.fr", name: "Jean", organisation: "Cabinet Martin", invitedAt: "2026-11-02T09:00:00.000Z", linkExpired: true }],
  });
  assert.equal(db.changes.length, 0); // reading only
});

// --- Search

test("search: signed in only, 2 characters at least", async () => {
  assert.equal((await call(fakeDb(), "/api/search?q=atlas")).status, 401);
  const db = scriptedDb((sql) => (isSessionQuery(sql) ? [sessionRow(7, false)] : []));
  const res = await call(db, "/api/search?q=%20a%20", { headers: asUser });
  assert.deepEqual([res.status, res.body], [400, { error: "search_too_short" }]);
});

test("search: a user finds only what the access rules give them, a few of each kind", async () => {
  const db = scriptedDb((sql) => {
    if (isSessionQuery(sql)) return [sessionRow(7, false)];
    if (sql.includes("FROM official_documents od")) {
      return [{ id: 3, fund_id: 5, fund_name: "Fonds Atlas", title: "Prospectus", as_of: "2026-10-01", archived_at: null, category: "Prospectus", file_name: "prospectus.pdf" }];
    }
    if (sql.includes("FROM publications p")) {
      return Array.from({ length: 6 }, (_, i) => ({ id: i + 1, category: "note", title: `Note ${i + 1}`, status: "published", published_at: new Date("2026-11-01T08:00:00Z") }));
    }
    if (sql.includes("FROM funds f")) return [{ id: 5, name: "Fonds Atlas", active: 1, share_class: "Part I · FR0010148007" }];
    return [];
  });
  const res = await call(db, "/api/search?q=%20atlas%20", { headers: asUser });
  assert.equal(res.status, 200);
  assert.deepEqual(res.body.funds, { rows: [{ id: 5, name: "Fonds Atlas", active: true, shareClass: "Part I · FR0010148007" }], more: false });
  assert.deepEqual(res.body.documents.rows[0], {
    id: 3,
    fund: { id: 5, name: "Fonds Atlas" },
    title: "Prospectus",
    fileName: "prospectus.pdf",
    category: "Prospectus",
    asOf: "2026-10-01",
    archived: false,
  });
  assert.equal(res.body.publications.rows.length, 5);
  assert.equal(res.body.publications.more, true);

  // Each query carries the user's access rule, and the text as a LIKE pattern
  const read = (part: string) => db.reads.find((r) => r.sql.includes(part))!;
  const funds = read("FROM fund_share_classes sc");
  assert.match(funds.sql, /f\.id IN \(SELECT f\.id FROM funds f JOIN range_access fa/);
  assert.deepEqual(funds.params, ["%atlas%", "%atlas%", "%atlas%", 7, "%atlas%", "%atlas%", "%atlas%", "%atlas%"]);
  const documents = read("FROM official_documents od");
  assert.match(documents.sql, /od\.archived_at IS NULL OR EXISTS/);
  assert.deepEqual(documents.params, [7, 7, "%atlas%", "%atlas%"]);
  assert.match(read("FROM publications p").sql, /p\.author_id = \? OR \(p\.status = 'published'/);
});

test("creating a fund, in a range, is recorded in the audit trail, in the same transaction", async () => {
  const answer = (sql: string) =>
    isSessionQuery(sql)
      ? [sessionRow(7, true)]
      : sql.startsWith("SELECT id FROM funds")
        ? [{ id: 12 }]
        : sql.startsWith("SELECT id, name FROM fund_ranges WHERE id = ? AND archived_at IS NULL FOR UPDATE")
          ? [{ id: 2, name: "Gamme A" }]
          : [];
  const db = scriptedDb(answer);
  const res = await call(db, "/api/admin/funds", post({ name: "  Fonds   B ", rangeId: 2 }, asUser));
  assert.deepEqual([res.status, res.body], [201, { id: 12 }]);
  assert.deepEqual(db.changes[0]!.params, ["Fonds B", 2]);
  assert.deepEqual(audited(db), ["fund.created"]);
  const entry = db.changes.find((c) => c.params[2] === "fund.created")!;
  assert.deepEqual(JSON.parse(String(entry.params[6])), { name: "Fonds B", rangeId: 2, range: "Gamme A" });

  // No range, or one that does not exist: nothing created
  const none = scriptedDb((sql) => (isSessionQuery(sql) ? [sessionRow(7, true)] : []));
  for (const body of [{ name: "Fonds C" }, { name: "Fonds C", rangeId: 99 }]) {
    const refused = await call(none, "/api/admin/funds", post(body, asUser));
    assert.deepEqual([refused.status, refused.body], [400, { error: "invalid_range" }], JSON.stringify(body));
  }
  assert.ok(!none.changes.some((c) => c.sql.startsWith("INSERT INTO funds")));
});

test("moving a fund to another range: recorded with the range before and after", async () => {
  const db = scriptedDb((sql) => {
    if (isSessionQuery(sql)) return [sessionRow(7, true)];
    if (sql.startsWith("SELECT f.name, f.active, f.range_id")) return [{ name: "Fonds A", active: 1, range_id: 2, range_name: "Gamme A" }];
    if (sql.startsWith("SELECT id, name FROM fund_ranges WHERE id = ? AND archived_at IS NULL FOR UPDATE")) return [{ id: 3, name: "Gamme B" }];
    return [];
  });
  assert.equal((await call(db, "/api/admin/funds/5", post({ name: "Fonds A", active: true, rangeId: 3 }, asUser))).status, 204);
  assert.deepEqual(db.changes.find((c) => c.sql.startsWith("UPDATE funds"))!.params, ["Fonds A", true, 3, 5]);
  const entry = db.changes.find((c) => c.params[2] === "fund.updated")!;
  assert.deepEqual(JSON.parse(String(entry.params[6])), {
    before: { name: "Fonds A", active: true, range: { id: 2, name: "Gamme A" } },
    after: { name: "Fonds A", active: true, range: { id: 3, name: "Gamme B" } },
  });
});

// Range 5 (Gamme A), holding funds or not, followed once or never
const rangeDb = ({ funds = false, followed = false } = {}) =>
  scriptedDb((sql) => {
    if (isSessionQuery(sql)) return [sessionRow(7, true)];
    if (sql.startsWith("SELECT name FROM fund_ranges WHERE id = ?")) return [{ name: "Gamme A" }];
    if (sql.startsWith("SELECT id FROM funds WHERE range_id = ?")) return funds ? [{ id: 9 }] : [];
    if (sql.startsWith("SELECT id FROM range_access WHERE range_id = ?")) return followed ? [{ id: 40 }] : [];
    return [];
  });

test("a range is deleted only once it holds no fund", async () => {
  const db = rangeDb({ funds: true });
  const res = await call(db, "/api/admin/ranges/5/delete", post({}, asUser));
  assert.deepEqual([res.status, res.body], [409, { error: "range_has_funds" }]);
  assert.equal(db.changes.length, 0);
});

test("an empty range nobody ever followed is deleted, with its links", async () => {
  const db = rangeDb();
  assert.equal((await call(db, "/api/admin/ranges/5/delete", post({}, asUser))).status, 204);
  assert.ok(db.changes.some((c) => c.sql === "DELETE FROM range_organisations WHERE range_id = ?" && c.params[0] === 5));
  assert.ok(db.changes.some((c) => c.sql === "DELETE FROM fund_ranges WHERE id = ?" && c.params[0] === 5));
  assert.deepEqual(audited(db), ["range.deleted"]);
  const entry = db.changes.find((c) => c.params[2] === "range.deleted")!;
  assert.deepEqual(JSON.parse(String(entry.params[6])), { name: "Gamme A", archived: false, accessesEnded: 1, organisationsUnlinked: 1 });
});

test("an empty range followed once is archived: its accesses end and stay, its name is freed", async () => {
  const db = rangeDb({ followed: true });
  assert.equal((await call(db, "/api/admin/ranges/5/delete", post({}, asUser))).status, 204);
  assert.ok(!db.changes.some((c) => c.sql.startsWith("DELETE FROM fund_ranges") || c.sql.startsWith("DELETE FROM range_access")));
  const ended = db.changes.find((c) => c.sql.startsWith("UPDATE range_access SET ends_on"))!;
  assert.deepEqual(ended.params.slice(1), [7, 5]); // ended by the administrator, for range 5
  const archived = db.changes.find((c) => c.sql.startsWith("UPDATE fund_ranges SET name = ?, archived_at"))!;
  assert.deepEqual(archived.params, ["Gamme A (supprimée, n° 5)", 5]);
  assert.equal(archivedName("x".repeat(200), 12).length, 200);
});

// Range 5 (Gamme A), organisation 3 (Martin, of type `type`), already linked to `links`
const linkDb = (links: { organisation_id: number; side: string }[] = [], type = "management_company") =>
  scriptedDb((sql) => {
    if (isSessionQuery(sql)) return [sessionRow(7, true)];
    if (sql.startsWith("SELECT name FROM fund_ranges WHERE id = ?")) return [{ name: "Gamme A" }];
    if (sql.startsWith("SELECT name, type FROM organisations WHERE id = ? AND active")) return [{ name: "Cabinet Martin", type }];
    if (sql.startsWith("SELECT organisation_id, side FROM range_organisations")) return links;
    if (sql.startsWith("SELECT ro.side, o.name FROM range_organisations")) return [{ side: "adviser", name: "Cabinet Martin" }];
    return [];
  });

test("linking an organisation to a range: managing it (one only) or advising it, never twice", async () => {
  const db = linkDb([{ organisation_id: 2, side: "manager" }]);
  const res = await call(db, "/api/admin/ranges/5/organisations", post({ organisationId: 3, side: "adviser" }, asUser));
  assert.equal(res.status, 204);
  assert.deepEqual(db.changes.find((c) => c.sql.startsWith("INSERT INTO range_organisations"))!.params, [5, 3, "adviser", 7]);
  assert.ok(db.reads.some((q) => q.sql === "SELECT name FROM fund_ranges WHERE id = ? AND archived_at IS NULL FOR UPDATE"), "the range is locked");
  assert.deepEqual(audited(db), ["range.organisation_linked"]);
  const entry = db.changes.find((c) => c.params[2] === "range.organisation_linked")!;
  assert.deepEqual(JSON.parse(String(entry.params[6])), { rangeId: 5, range: "Gamme A", organisation: "Cabinet Martin", side: "adviser" });

  const second = await call(linkDb([{ organisation_id: 2, side: "manager" }]), "/api/admin/ranges/5/organisations", post({ organisationId: 3, side: "manager" }, asUser));
  assert.deepEqual([second.status, second.body], [409, { error: "manager_taken" }]);
  const twice = await call(linkDb([{ organisation_id: 3, side: "adviser" }]), "/api/admin/ranges/5/organisations", post({ organisationId: 3, side: "adviser" }, asUser));
  assert.deepEqual([twice.status, twice.body], [409, { error: "already_linked" }]);
  const side = await call(linkDb(), "/api/admin/ranges/5/organisations", post({ organisationId: 3, side: "owner" }, asUser));
  assert.deepEqual([side.status, side.body], [400, { error: "invalid_side" }]);
});

test("unlinking an organisation: its people stop following the range today, their rows stay", async () => {
  const db = linkDb();
  const res = await call(db, "/api/admin/ranges/5/organisations/3/remove", post({}, asUser));
  assert.equal(res.status, 204);
  const ended = db.changes.find((c) => c.sql.startsWith("UPDATE range_access ra JOIN users u"))!;
  assert.match(String(ended.params[0]), /^\d{4}-\d{2}-\d{2}$/);
  assert.deepEqual(ended.params.slice(1), [7, 5, 3]);
  assert.deepEqual(db.changes.find((c) => c.sql.startsWith("DELETE FROM range_organisations"))!.params, [5, 3]);
  assert.ok(!db.changes.some((c) => c.sql.startsWith("DELETE FROM range_access")));
  const entry = db.changes.find((c) => c.params[2] === "range.organisation_unlinked")!;
  assert.deepEqual(JSON.parse(String(entry.params[6])), { rangeId: 5, organisation: "Cabinet Martin", side: "adviser", accessesEnded: 1 });
});

// Account 21 (Sophie, organisation 3), range 5 linked to organisation 3 when `linked`
const followDb = (user: Record<string, unknown> = {}, linked = true) =>
  scriptedDb((sql) => {
    if (isSessionQuery(sql)) return [sessionRow(7, true, 3)];
    if (sql.startsWith("SELECT id FROM fund_ranges WHERE id = ?")) return [{ id: 5 }];
    if (sql.startsWith("SELECT email, organisation_id, is_admin, is_auditor, active FROM users")) {
      return [{ email: "sophie@martin.fr", organisation_id: 3, is_admin: 0, is_auditor: 0, active: 1, ...user }];
    }
    if (sql.startsWith("SELECT side FROM range_organisations")) return linked ? [{ side: "adviser" }] : [];
    return [];
  });

test("following a range: a user of a linked organisation, on its side, from today, without end", async () => {
  const db = followDb();
  const res = await call(db, "/api/admin/ranges/5/followers", post({ userId: 21 }, asUser));
  assert.equal(res.status, 204);
  const insert = db.changes.find((c) => c.sql.startsWith("INSERT INTO range_access"))!;
  assert.match(insert.sql, /VALUES \(\?, \?, \?, 'contributor', \?, NULL, \?\)/);
  assert.deepEqual([...insert.params.slice(0, 3), insert.params[4]], [5, 21, "adviser", 7]);
  const entry = db.changes.find((c) => c.params[2] === "range.follower_added")!;
  assert.deepEqual(JSON.parse(String(entry.params[6])), { rangeId: 5, email: "sophie@martin.fr", organisationId: 3, side: "adviser" });

  const notLinked = await call(followDb({}, false), "/api/admin/ranges/5/followers", post({ userId: 21 }, asUser));
  assert.deepEqual([notLinked.status, notLinked.body], [400, { error: "organisation_not_linked" }]);
  for (const user of [{ is_admin: 1 }, { is_auditor: 1 }, { organisation_id: null }, { active: 0 }]) {
    const res = await call(followDb(user), "/api/admin/ranges/5/followers", post({ userId: 21 }, asUser));
    assert.deepEqual([res.status, res.body], [400, { error: "invalid_user" }], JSON.stringify(user));
  }
});

test("only a management company manages a range; a CGP firm advises it", async () => {
  const cgp = await call(linkDb([], "cgp"), "/api/admin/ranges/5/organisations", post({ organisationId: 3, side: "manager" }, asUser));
  assert.deepEqual([cgp.status, cgp.body], [400, { error: "not_a_management_company" }]);
  assert.equal((await call(linkDb([], "cgp"), "/api/admin/ranges/5/organisations", post({ organisationId: 3, side: "adviser" }, asUser))).status, 204);
});

test("a management company that manages a range cannot become a CGP firm", async () => {
  const company = (manages: boolean) =>
    scriptedDb((sql) => {
      if (isSessionQuery(sql)) return [sessionRow(7, true, null)];
      if (sql.startsWith("SELECT name, type FROM organisations WHERE id = ? FOR UPDATE")) return [{ name: "SGP", type: "management_company" }];
      if (sql.startsWith("SELECT range_id FROM range_organisations WHERE organisation_id = ? AND side = 'manager'")) return manages ? [{ range_id: 5 }] : [];
      return [];
    });
  const refused = company(true);
  const res = await call(refused, "/api/admin/organisations/4", post({ name: "SGP", type: "cgp" }, asUser));
  assert.deepEqual([res.status, res.body], [409, { error: "organisation_manages_funds" }]);
  assert.ok(!refused.changes.some((c) => c.sql.startsWith("UPDATE organisations")));
  assert.equal((await call(company(false), "/api/admin/organisations/4", post({ name: "SGP", type: "cgp" }, asUser))).status, 200);
});

test("an organisation needs a known type", async () => {
  const res = await call(signedIn(true), "/api/admin/organisations", post({ name: "Cabinet X", type: "bank" }, asUser));
  assert.deepEqual([res.status, res.body], [400, { error: "invalid_type" }]);
});

test("audit trail: a malformed filter is refused", async () => {
  const res = await call(signedIn(true), "/api/admin/audit?from=yesterday", { headers: asUser });
  assert.deepEqual([res.status, res.body], [400, { error: "invalid_filter" }]);
});

test("audit trail export: CSV, and the export itself is recorded", async () => {
  const db = scriptedDb((sql) => (isSessionQuery(sql) ? [sessionRow(7, true)] : []));
  const res = await call(db, "/api/admin/audit.csv?from=2026-11-01", { headers: asUser });
  assert.equal(res.status, 200);
  assert.match(res.headers.get("content-type") ?? "", /text\/csv/);
  assert.match(res.body, /^id;date_utc;/); // fetch's text() drops the BOM; it is checked in access.test.ts
  assert.deepEqual(audited(db), ["audit.exported"]);
});

// --- Feedback (« Donner mon avis »)

const feedbackDb = (role: boolean | Role, feedback: unknown[] = []) =>
  scriptedDb((sql) => {
    if (isSessionQuery(sql)) return [sessionRow(7, role)];
    if (sql.startsWith("SELECT LAST_INSERT_ID()")) return [{ id: 11 }];
    if (sql.startsWith("SELECT handled_at FROM feedback")) return feedback;
    return [];
  });

test("feedback: any signed-in user sends one, kept with the page it came from, audited without its text", async () => {
  assert.equal((await call(fakeDb(), "/api/feedback", post({ body: "Une idée" }))).status, 401);

  const db = feedbackDb(false);
  const res = await call(db, "/api/feedback", post({ body: "  Il manque un export Excel.\r\nMerci  ", page: "/conseils/12?status=new#top" }, asUser));
  assert.deepEqual([res.status, res.body], [201, { id: 11 }]);
  const insert = db.changes.find((c) => c.sql.startsWith("INSERT INTO feedback"));
  assert.deepEqual(insert?.params, [7, "/conseils/12", "Il manque un export Excel.\nMerci"]);
  assert.deepEqual(audited(db), ["feedback.sent"]);
  const entry = db.changes.find((c) => c.sql.includes("INSERT INTO audit_log"))!;
  assert.doesNotMatch(JSON.stringify(entry.params), /export Excel/);
});

test("feedback: an empty or too long text is refused; a page outside the site is not kept", async () => {
  for (const body of ["", "   ", 42, "x".repeat(5001)]) {
    const res = await call(feedbackDb(false), "/api/feedback", post({ body }, asUser));
    assert.deepEqual([res.status, res.body], [400, { error: "invalid_feedback" }]);
  }
  for (const page of ["https://evil.test/x", "//evil.test/x", "/\\evil.test", "conseils", 12, `/${"a".repeat(300)}`]) {
    const db = feedbackDb(false);
    assert.equal((await call(db, "/api/feedback", post({ body: "Bien", page }, asUser))).status, 201);
    assert.equal(db.changes.find((c) => c.sql.startsWith("INSERT INTO feedback"))?.params[1], null, String(page));
  }
});

test("feedback: an auditor sends none (read only)", async () => {
  const db = feedbackDb("auditor");
  const res = await call(db, "/api/feedback", post({ body: "Une idée" }, asUser));
  assert.deepEqual([res.status, res.body], [403, { error: "read_only" }]);
  assert.equal(db.changes.some((c) => c.sql.startsWith("INSERT INTO feedback")), false);
});

test("feedback list: administrators and auditors; a user is refused", async () => {
  assert.deepEqual((await call(feedbackDb(false), "/api/admin/feedback", { headers: asUser })).status, 403);
  const row = {
    id: 4,
    page: "/fonds",
    body: "Bug sur téléphone",
    created_at: new Date("2026-12-01T09:00:00Z"),
    handled_at: null,
    user_id: 9,
    user_name: "",
    user_email: "cgp@cabinet.fr",
    organisation: "Cabinet",
    handler_name: null,
    handler_email: null,
  };
  for (const role of ["admin", "auditor"] as const) {
    const db = scriptedDb((sql) => (isSessionQuery(sql) ? [sessionRow(7, role)] : sql.includes("FROM feedback f") ? [row] : []));
    const res = await call(db, "/api/admin/feedback", { headers: asUser });
    assert.equal(res.status, 200);
    assert.deepEqual(res.body, [
      {
        id: 4,
        page: "/fonds",
        body: "Bug sur téléphone",
        createdAt: "2026-12-01T09:00:00.000Z",
        author: { id: 9, name: "cgp@cabinet.fr", organisation: "Cabinet" },
        handledAt: null,
        handledBy: null,
      },
    ]);
  }
});

test("feedback: an administrator marks one handled, then reopens it; each change audited", async () => {
  const open = feedbackDb(true, [{ handled_at: null }]);
  assert.equal((await call(open, "/api/admin/feedback/4/handled", post({ handled: true }, asUser))).status, 204);
  assert.deepEqual(open.changes.find((c) => c.sql.startsWith("UPDATE feedback"))?.params, [7, 4]);
  assert.deepEqual(audited(open), ["feedback.handled"]);

  const done = feedbackDb(true, [{ handled_at: new Date() }]);
  assert.equal((await call(done, "/api/admin/feedback/4/handled", post({ handled: false }, asUser))).status, 204);
  assert.match(done.changes.find((c) => c.sql.startsWith("UPDATE feedback"))!.sql, /handled_at = NULL/);
  assert.deepEqual(audited(done), ["feedback.reopened"]);

  const same = feedbackDb(true, [{ handled_at: null }]);
  assert.equal((await call(same, "/api/admin/feedback/4/handled", post({ handled: false }, asUser))).status, 204);
  // Nothing to change, nothing recorded
  assert.equal(same.changes.some((c) => c.sql.startsWith("UPDATE feedback")), false);
  assert.deepEqual(audited(same), []);

  assert.equal((await call(feedbackDb(true), "/api/admin/feedback/4/handled", post({ handled: true }, asUser))).status, 404);
  assert.equal((await call(feedbackDb(true, [{ handled_at: null }]), "/api/admin/feedback/4/handled", post({ handled: "yes" }, asUser))).status, 400);
  assert.equal((await call(feedbackDb(false, [{ handled_at: null }]), "/api/admin/feedback/4/handled", post({ handled: true }, asUser))).status, 403);
});

// --- Requests

// A signed-in user and request 8 about fund 5 (range 2), seen with the given side on the range
// (null: not following it) and level
const requestAnswer =
  (side: string | null, status = "new", role: boolean | Role = false, level: string | null = side ? "contributor" : null) =>
  (sql: string): unknown[] => {
    if (isSessionQuery(sql)) return [sessionRow(7, role)];
    // The access rule on the conseil (access.ts visibleRequests): one of its funds, or everything
    if (sql.startsWith("SELECT r.id FROM requests r WHERE r.id = ?")) return side || role === true || role === "admin" || role === "auditor" ? [{ id: 8 }] : [];
    if (sql.includes("FROM requests r")) {
      return [
        { id: 8, fund_id: 5, range_id: 2, range_name: "Gamme A", type: "question", subject: "S", form: null, status, outcome: null, author_id: 9, assigned_to: null, side, level },
      ];
    }
    if (sql.includes("FROM request_funds rf JOIN funds f")) return [{ request_id: 8, id: 5, name: "Fonds A", first: 1 }];
    if (sql.startsWith("SELECT fund_id FROM request_funds WHERE request_id = ?")) return [{ fund_id: 5 }];
    // The funds written on, among those of the ranges the user follows (adviserFunds)
    if (sql.startsWith("SELECT f.id, f.range_id, fa.side, fa.level FROM funds f")) return side ? [{ id: 5, range_id: 2, side, level }] : [];
    if (sql.startsWith("SELECT id FROM funds WHERE id IN")) return [{ id: 5 }];
    if (sql.includes("FROM funds f LEFT JOIN fund_ranges")) return [{ id: 5, name: "Fonds A", active: 1, range_id: 2, range_name: "Gamme A", side, level }];
    if (sql.startsWith("SELECT LAST_INSERT_ID()")) return [{ id: 8, n: 4 }]; // the new request, then its reference number
    return [];
  };
const requestDb = (...args: Parameters<typeof requestAnswer>) => scriptedDb(requestAnswer(...args));

// What a reader of a request may do: nothing
const NO_ACTION = { edit: false, amend: false, reply: false, note: false, take: false, setStatus: [], close: [], validateClose: false, contestClose: false, reopen: false };

// Request 8 whose closure waits for the adviser side: outcome and conclusion proposed by manager 4, on version 2
const closingDb = (side: string | null) =>
  scriptedDb((sql) => {
    const base = requestAnswer(side, "closing")(sql);
    if (sql.includes("FROM requests r") && !sql.startsWith("SELECT r.id FROM requests r WHERE r.id = ?")) {
      return base.map((r) => ({ ...(r as object), outcome: "followed", outcome_reason: "Ordre passé le 12/11" }));
    }
    if (sql.startsWith("SELECT id, proposed_by FROM request_closures")) return [{ id: 3, proposed_by: 4 }]; // closure 3, waiting
    if (sql.startsWith("SELECT MAX(version) AS version FROM request_versions")) return [{ version: 2 }];
    return base;
  });

test("a request about funds the user does not see answers 404", async () => {
  const res = await call(requestDb(null), "/api/requests/8", { headers: asUser });
  assert.deepEqual([res.status, res.body], [404, { error: "not_found" }]);
});

test("a member reads the request; the reading is recorded", async () => {
  const db = requestDb("adviser");
  const res = await call(db, "/api/requests/8", { headers: asUser });
  assert.equal(res.status, 200);
  assert.deepEqual(res.body.actions, { ...NO_ACTION, amend: true, reply: true });
  assert.deepEqual([res.body.funds, res.body.range], [[{ id: 5, name: "Fonds A" }], { id: 2, name: "Gamme A" }]);
  assert.deepEqual(audited(db), ["request.viewed"]);
});

test("only the adviser side creates a request", async () => {
  const body = { fundIds: [5], subject: "Frais", message: "Quels frais ?" };
  const asManager = await call(requestDb("manager"), "/api/requests", post(body, asUser));
  assert.deepEqual([asManager.status, asManager.body], [403, { error: "adviser_only" }]);

  const db = requestDb("adviser");
  const asAdviser = await call(db, "/api/requests", post(body, asUser));
  assert.deepEqual([asAdviser.status, asAdviser.body], [201, { id: 8, reference: `CON-${new Date().getUTCFullYear()}-00004` }]);
  assert.ok(db.changes.some((c) => c.sql.startsWith("INSERT INTO messages") && c.params[2] === "Quels frais ?"));
  assert.deepEqual(db.changes.find((c) => c.sql.startsWith("INSERT INTO request_funds"))!.params, [8, 5]);
  const created = db.changes.find((c) => c.sql.startsWith("INSERT INTO events") && c.params[0] === "request.created")!;
  assert.deepEqual(JSON.parse(String(created.params[4])).funds, [5]);
  assert.deepEqual(audited(db), ["request.created"]);
});

test("a conseil may be sent without a message: the thread starts with its content", async () => {
  const db = requestDb("adviser");
  const res = await call(db, "/api/requests", post({ fundIds: [5], subject: "Renforcer la tech" }, asUser));
  assert.equal(res.status, 201);
  assert.ok(!db.changes.some((c) => c.sql.startsWith("INSERT INTO messages")));
  assert.ok(db.changes.some((c) => c.sql.startsWith("INSERT INTO request_versions")));
  const noSubject = await call(requestDb("adviser"), "/api/requests", post({ fundIds: [5], message: "Bonjour" }, asUser));
  assert.deepEqual([noSubject.status, noSubject.body], [400, { error: "invalid_subject" }]);
});

test("a conseil about several funds: one request, each fund recorded; funds of two ranges are refused", async () => {
  const body = { fundIds: [5, 6], subject: "Renforcer la tech", message: "Proposition", form: { lines: [{ instrument: "Nasdaq 100", side: "buy", amount: "+2 %" }] } };
  const followed = (id: number, range: number) => ({ id, range_id: range, side: "adviser", level: "contributor" });
  const sameRange = scriptedDb((sql) =>
    sql.startsWith("SELECT f.id, f.range_id, fa.side, fa.level FROM funds f") ? [followed(5, 2), followed(6, 2)] : requestAnswer("adviser")(sql),
  );
  const res = await call(sameRange, "/api/requests", post(body, asUser));
  assert.equal(res.status, 201);
  assert.deepEqual(sameRange.changes.find((c) => c.sql.startsWith("INSERT INTO request_funds"))!.params, [8, 5, 8, 6]);
  assert.deepEqual(sameRange.changes.find((c) => c.sql.startsWith("INSERT INTO requests"))!.params[0], 5); // the first one, for the events envelope

  // Two ranges, both followed by the user
  const twoRanges = scriptedDb((sql) =>
    sql.startsWith("SELECT f.id, f.range_id, fa.side, fa.level FROM funds f") ? [followed(5, 2), followed(6, 3)] : requestAnswer("adviser")(sql),
  );
  const refused = await call(twoRanges, "/api/requests", post(body, asUser));
  assert.deepEqual([refused.status, refused.body], [400, { error: "funds_not_in_one_range" }]);
  assert.ok(!twoRanges.changes.some((c) => c.sql.startsWith("INSERT INTO requests")));
});

test("a fund of a range the user does not follow answers like a missing one, and the attempt is recorded", async () => {
  const body = { fundIds: [5, 6], subject: "Renforcer la tech", draft: true };
  // Fund 6 exists, in another range: only fund 5 is among the user's
  const hidden = scriptedDb((sql) => (sql.startsWith("SELECT id FROM funds WHERE id IN") ? [{ id: 6 }] : requestAnswer("adviser")(sql)));
  const other = await call(hidden, "/api/requests", post(body, asUser));
  assert.deepEqual([other.status, other.body], [400, { error: "invalid_fund" }]);
  assert.deepEqual(denials(hidden), ["not_a_member"]);
  // Fund 6 does not exist: the same answer, nothing to record
  const nothing = scriptedDb((sql) => (sql.startsWith("SELECT id FROM funds WHERE id IN") ? [] : requestAnswer("adviser")(sql)));
  const missing = await call(nothing, "/api/requests", post(body, asUser));
  assert.deepEqual([missing.status, missing.body], [400, { error: "invalid_fund" }]);
  assert.deepEqual(denials(nothing), []);
});

test("the refused access to a hidden fund is recorded once the transaction is over, never on the pool while it is open", async () => {
  // As in MySQL: the transaction holds a connection of its own, and what is written on the pool
  // meanwhile needs another one. Ten refusals at once each waiting for an eleventh connection
  // would leave the pool of ten waiting forever.
  const base = scriptedDb((sql) => (sql.startsWith("SELECT id FROM funds WHERE id IN") ? [{ id: 6 }] : requestAnswer("adviser")(sql)));
  let open = false;
  const onPoolDuringTx: string[] = [];
  const inner: Db = { rows: base.rows, run: base.run, tx: (work) => work(inner) };
  const db = {
    ...base,
    rows: <T>(sql: string, params?: unknown[]) => {
      if (open) onPoolDuringTx.push(sql);
      return base.rows<T>(sql, params);
    },
    run: (sql: string, params?: unknown[]) => {
      if (open) onPoolDuringTx.push(sql);
      return base.run(sql, params);
    },
    tx: async <T>(work: (d: Db) => Promise<T>) => {
      open = true;
      try {
        return await work(inner);
      } finally {
        open = false;
      }
    },
  };
  const res = await call(db, "/api/requests", post({ fundIds: [5, 6], subject: "Renforcer la tech", draft: true }, asUser));
  assert.deepEqual([res.status, res.body], [400, { error: "invalid_fund" }]);
  assert.deepEqual(onPoolDuringTx, []);
  assert.deepEqual(denials(db), ["not_a_member"]);
  const entry = db.changes.find((c) => c.params[2] === "access.denied")!;
  assert.equal(JSON.parse(String(entry.params[6])).reason, "not_a_member");
});

test("an adviser cannot take or close a request", async () => {
  const take = await call(requestDb("adviser"), "/api/requests/8/take", post({}, asUser));
  const close = await call(requestDb("adviser"), "/api/requests/8/close", post({ outcome: "followed", reason: "Fait" }, asUser));
  assert.deepEqual([take.status, close.status], [409, 409]);
});

test("a manager proposes the closure: an outcome and a conclusion, waiting for the adviser side; « answered » is no longer given", async () => {
  const noConclusion = await call(requestDb("manager"), "/api/requests/8/close", post({ outcome: "followed", reason: " " }, asUser));
  assert.deepEqual([noConclusion.status, noConclusion.body], [400, { error: "invalid_conclusion" }]);
  const answered = await call(requestDb("manager"), "/api/requests/8/close", post({ outcome: "answered", reason: "Fait" }, asUser));
  assert.equal(answered.status, 409);
  const db = requestDb("manager");
  const ok = await call(db, "/api/requests/8/close", post({ outcome: "followed", reason: "Frais communiqués le 10/11" }, asUser));
  assert.equal(ok.status, 204);
  const update = db.changes.find((c) => c.sql.startsWith("UPDATE requests SET status = 'closing'"))!;
  assert.deepEqual(update.params, ["followed", "Frais communiqués le 10/11", 7, 8]);
  assert.ok(!update.sql.includes("closed_at"), "closed only once validated");
  // The conclusion goes into its closure; the event only points to it
  const closure = db.changes.find((c) => c.sql.startsWith("INSERT INTO request_closures"))!;
  assert.deepEqual(closure.params, [8, null, "followed", "Frais communiqués le 10/11", 7]);
  const proposed = db.changes.find((c) => c.sql.startsWith("INSERT INTO events"))!;
  assert.deepEqual([proposed.params[0], JSON.parse(String(proposed.params[4]))], [
    "request.close_proposed",
    { from: "new", outcome: "followed", version: null, closureId: 8 },
  ]);
  assert.deepEqual(audited(db), ["request.close_proposed"]);
});

test("a closure to validate: an adviser validates it, the conseil is closed; nothing else can happen meanwhile", async () => {
  const db = closingDb("adviser");
  const read = await call(db, "/api/requests/8", { headers: asUser });
  assert.deepEqual(read.body.actions, { ...NO_ACTION, validateClose: true, contestClose: true });
  assert.equal((await call(db, "/api/requests/8/close/validate", post({}, asUser))).status, 204);
  assert.ok(db.changes.some((c) => c.sql.startsWith("UPDATE requests SET status = 'closed', closed_at = UTC_TIMESTAMP()") && c.params[0] === 8));
  const decided = db.changes.find((c) => c.sql.startsWith("UPDATE request_closures SET decision = 'validated'"))!;
  assert.deepEqual(decided.params, [7, 3]);
  const closed = db.changes.find((c) => c.sql.startsWith("INSERT INTO events"))!;
  assert.deepEqual([closed.params[0], closed.params[3], JSON.parse(String(closed.params[4]))], [
    "request.closed",
    7, // the adviser who validated
    { from: "closing", outcome: "followed", version: 2, proposedBy: 4, closureId: 3 },
  ]);
  assert.deepEqual(audited(db).filter((a) => a !== "request.viewed"), ["request.closed"]);

  // The manager side waits: no reply, no new closure, no validation of their own
  const manager = closingDb("manager");
  assert.deepEqual((await call(manager, "/api/requests/8", { headers: asUser })).body.actions, NO_ACTION);
  for (const [path, body] of [
    ["/api/requests/8/close/validate", {}],
    ["/api/requests/8/messages", { body: "Autre chose" }],
    ["/api/requests/8/close", { outcome: "not_followed", reason: "Autre bilan" }],
  ] as const) {
    assert.equal((await call(manager, path, post(body, asUser))).status, 409, path);
  }
});

test("a closure to validate: an adviser contests it, with a reason; back in analysis, the outcome cleared", async () => {
  const noReason = await call(closingDb("adviser"), "/api/requests/8/close/contest", post({ reason: "" }, asUser));
  assert.deepEqual([noReason.status, noReason.body], [400, { error: "invalid_reason" }]);
  const db = closingDb("adviser");
  assert.equal((await call(db, "/api/requests/8/close/contest", post({ reason: "L'ordre n'a pas été passé" }, asUser))).status, 204);
  const update = db.changes.find((c) => c.sql.startsWith("UPDATE requests SET status = 'in_progress'"))!;
  assert.match(update.sql, /outcome = NULL, outcome_reason = NULL/);
  const decided = db.changes.find((c) => c.sql.startsWith("UPDATE request_closures SET decision = 'contested'"))!;
  assert.deepEqual(decided.params, [7, "L'ordre n'a pas été passé", 3]);
  const contested = db.changes.find((c) => c.sql.startsWith("INSERT INTO events"))!;
  assert.deepEqual([contested.params[0], JSON.parse(String(contested.params[4]))], [
    "request.close_contested",
    { outcome: "followed", closureId: 3 },
  ]);
  assert.deepEqual(audited(db), ["request.close_contested"]);
  // Nothing to contest on a conseil in analysis
  assert.equal((await call(requestDb("adviser", "in_progress"), "/api/requests/8/close/contest", post({ reason: "x" }, asUser))).status, 409);
});

test("nobody writes in a closed request", async () => {
  const res = await call(requestDb("manager", "closed"), "/api/requests/8/messages", post({ body: "Encore une chose" }, asUser));
  assert.deepEqual([res.status, res.body], [409, { error: "not_allowed" }]);
});

test("a manager answering a new request takes it, and it waits for the adviser", async () => {
  const db = requestDb("manager");
  const res = await call(db, "/api/requests/8/messages", post({ body: "Je regarde" }, asUser));
  assert.equal(res.status, 204);
  const update = db.changes.find((c) => c.sql.startsWith("UPDATE requests SET status"))!;
  assert.deepEqual(update.params, ["waiting_adviser", true, 7, 8]);
  const events = db.changes.filter((c) => c.sql.startsWith("INSERT INTO events")).map((c) => c.params[0]);
  assert.deepEqual(events, ["request.message_added", "request.taken"]);
  const message = db.changes.find((c) => c.sql.startsWith("INSERT INTO messages"))!;
  assert.deepEqual(message.params, [8, 7, "manager", "Je regarde"]); // the side is recorded with the message
});

test("the adviser answering while the manager waits for them gives the hand back", async () => {
  const db = requestDb("adviser", "waiting_adviser");
  assert.equal((await call(db, "/api/requests/8/messages", post({ body: "Voici" }, asUser))).status, 204);
  assert.deepEqual(db.changes.find((c) => c.sql.startsWith("UPDATE requests SET status"))!.params, ["in_progress", false, 7, 8]);
  const events = db.changes.filter((c) => c.sql.startsWith("INSERT INTO events")).map((c) => c.params[0]);
  assert.deepEqual(events, ["request.message_added", "request.status_changed"]);
});

test("nobody moves the status by hand", async () => {
  const db = requestDb("manager", "in_progress");
  const res = await call(db, "/api/requests/8/status", post({ status: "waiting_adviser" }, asUser));
  assert.deepEqual([res.status, res.body], [409, { error: "not_allowed" }]);
  assert.ok(!db.changes.some((c) => c.sql.startsWith("UPDATE requests")));
});

test("the list of requests is filtered on the user's funds (one of each conseil's)", async () => {
  const db = requestDb("adviser");
  const res = await call(db, "/api/requests?status=open&todo=1", { headers: asUser });
  assert.equal(res.status, 200);
  const list = db.reads.find((q) => q.sql.includes("ORDER BY r.updated_at DESC"))!;
  assert.match(list.sql, /EXISTS \(SELECT 1 FROM request_funds rf WHERE rf\.request_id = r\.id AND rf\.fund_id IN \(SELECT f\.id FROM funds f JOIN range_access fa/);
  assert.match(list.sql, /r\.status NOT IN \('closed', 'draft'\)/);
  assert.match(list.sql, /\(r\.status <> 'draft' OR r\.author_id = \?\)/); // nobody else's drafts
  assert.match(list.sql, /fa\.side = 'adviser' AND r\.status IN \('waiting_adviser', 'closing', 'draft'\)/); // closures to validate: the advisers'
  assert.equal((await call(db, "/api/requests?status=lost", { headers: asUser })).status, 400);
});

test("the list's column filters: several values each, any of them", async () => {
  const db = requestDb("manager");
  const res = await call(db, "/api/requests?status=new,in_progress&fund=5,6&range=2&assignee=me,none", { headers: asUser });
  assert.equal(res.status, 200);
  const list = db.reads.find((q) => q.sql.includes("ORDER BY r.updated_at DESC"))!;
  assert.match(list.sql, /r\.status IN \(\?, \?\)/);
  assert.match(list.sql, /rff\.fund_id IN \(\?, \?\)/);
  assert.match(list.sql, /fg\.range_id IN \(\?\)/);
  assert.match(list.sql, /\(r\.assigned_to = \? OR r\.assigned_to IS NULL\)/);
  // Their values in the order of the conditions, after the visibility rule's
  assert.deepEqual(list.params.slice(-6), ["new", "in_progress", 5, 6, 2, 7]);
  for (const bad of ["status=new,lost", "fund=5,x", "assignee=everyone", "range=0"]) {
    assert.equal((await call(requestDb("manager"), `/api/requests?${bad}`, { headers: asUser })).status, 400, bad);
  }
});

test("the audit trail's column filters: several accounts, funds, action groups and outcomes", async () => {
  const db = scriptedDb((sql) => (isSessionQuery(sql) ? [sessionRow(7, true)] : []));
  const res = await call(db, "/api/admin/audit?user=7,9&fund=5&action=fund.,user.&outcome=denied,blocked", { headers: asUser });
  assert.equal(res.status, 200);
  const read = db.reads.find((q) => q.sql.includes("ORDER BY id DESC"))!;
  assert.match(read.sql, /user_id IN \(\?, \?\) AND fund_id IN \(\?\) AND \(action LIKE \? OR action LIKE \?\) AND outcome IN \(\?, \?\)/);
  assert.deepEqual(read.params, [7, 9, 5, "fund.%", "user.%", "denied", "blocked"]);
  assert.equal((await call(db, "/api/admin/audit?outcome=ok,maybe", { headers: asUser })).status, 400);
  assert.equal((await call(db, "/api/admin/audit?action=fund.,DROP", { headers: asUser })).status, 400);
});

test("a failed sign-in with an unknown address is recorded without the typed address", async () => {
  const db = scriptedDb(() => []);
  await call(db, "/api/auth/login", post({ email: "MyPassword123@x.fr", password: "whatever-password" }));
  const entry = db.changes.find((c) => c.sql.includes("INSERT INTO audit_log"))!;
  assert.deepEqual(entry.params.slice(0, 3), [null, null, "auth.sign_in_failed"]);
  assert.ok(!JSON.stringify(entry.params).includes("MyPassword123"));
  assert.equal(entry.params[8], "failed"); // outcome
});

// --- Refused accesses are recorded

const denials = (db: { changes: Query[] }) =>
  db.changes
    .filter((c) => c.sql.includes("INSERT INTO audit_log") && c.params[2] === "access.denied")
    .map((c) => JSON.parse(String(c.params[6])).reason);

test("an existing request about funds the user cannot see: 404, and the attempt is recorded", async () => {
  const db = requestDb(null);
  const res = await call(db, "/api/requests/8", { headers: asUser });
  assert.equal(res.status, 404);
  assert.deepEqual(denials(db), ["not_a_member"]);
  const entry = db.changes.find((c) => c.params[2] === "access.denied")!;
  assert.deepEqual([entry.params[8], entry.params[9]], ["denied", "user"]); // outcome, role
});

test("a fund that does not exist is not recorded as a refused access", async () => {
  const db = fundDb(false, null);
  assert.equal((await call(db, "/api/funds/5", { headers: asUser })).status, 404);
  assert.deepEqual(denials(db), []);
});

test("a plain user on an administration page: 403, recorded", async () => {
  const db = scriptedDb((sql) => (isSessionQuery(sql) ? [sessionRow(7, false)] : []));
  assert.equal((await call(db, "/api/admin/users", { headers: asUser })).status, 403);
  assert.deepEqual(denials(db), ["admin_only"]);
});

// --- Read-only access

test("a reader sees the request but can neither reply nor create one", async () => {
  const read = await call(requestDb("adviser", "new", false, "reader"), "/api/requests/8", { headers: asUser });
  assert.deepEqual(read.body.actions, NO_ACTION);
  const reply = await call(requestDb("manager", "new", false, "reader"), "/api/requests/8/messages", post({ body: "Je regarde" }, asUser));
  assert.equal(reply.status, 409);
  const body = { fundIds: [5], subject: "Frais", message: "Quels frais ?" };
  const create = await call(requestDb("adviser", "new", false, "reader"), "/api/requests", post(body, asUser));
  assert.deepEqual([create.status, create.body], [403, { error: "read_only" }]);
});

// --- Auditor (compliance): reads everything, changes nothing

test("an auditor reads the administration and the audit trail; each page read is recorded", async () => {
  const db = scriptedDb((sql) => (isSessionQuery(sql) ? [sessionRow(7, "auditor")] : []));
  for (const path of ["/api/admin/users", "/api/admin/funds", "/api/admin/audit?action=user.deactivated"]) {
    assert.equal((await call(db, path, { headers: asUser })).status, 200, path);
  }
  // An activation link opened in the auditor's browser: its single-use token never goes into the trail
  await call(db, "/api/account/activation?token=secret-token-value", { headers: asUser });
  const viewed = db.changes.filter((c) => c.params[2] === "auditor.viewed").map((c) => JSON.parse(String(c.params[6])).path);
  assert.deepEqual(viewed, ["/api/admin/users", "/api/admin/funds", "/api/admin/audit?action=user.deactivated", "/api/account/activation"]);
});

test("an auditor sees every fund without being a member, and cannot act on a request", async () => {
  const res = await call(requestDb(null, "new", "auditor"), "/api/requests/8", { headers: asUser });
  assert.equal(res.status, 200);
  assert.deepEqual(res.body.actions, NO_ACTION);
});

test("every change an auditor tries is refused and recorded, signing out apart", async () => {
  const db = scriptedDb((sql) => (isSessionQuery(sql) ? [sessionRow(7, "auditor")] : []));
  const attempts: [string, unknown][] = [
    ["/api/admin/funds", { name: "Fonds Z" }],
    ["/api/requests/8/messages", { body: "Bonjour" }],
    ["/api/organisation/users", { email: "x@y.fr" }],
  ];
  for (const [path, body] of attempts) {
    const res = await call(db, path, post(body, asUser));
    assert.deepEqual([res.status, res.body], [403, { error: "read_only" }], path);
  }
  assert.deepEqual(denials(db), ["auditor_read_only", "auditor_read_only", "auditor_read_only"]);
  assert.ok(!db.changes.some((c) => /^(INSERT INTO (funds|messages|users)|UPDATE)/.test(c.sql)));
  assert.equal((await call(db, "/api/auth/logout", post({}, asUser))).status, 303); // signed out, back to the sign-in page
});

// --- Organisations and fund access periods

test("deactivating an organisation signs all its accounts out", async () => {
  const db = scriptedDb((sql) => (isSessionQuery(sql) ? [sessionRow(7, true, 1)] : []));
  const res = await call(db, "/api/admin/organisations/3/active", post({ active: false }, asUser));
  assert.equal(res.status, 204);
  assert.ok(db.changes.some((c) => c.sql.startsWith("DELETE s FROM sessions s JOIN users u") && c.params[0] === 3));
  // Their pending activation and reset links stop working too
  assert.ok(db.changes.some((c) => c.sql.startsWith("UPDATE account_tokens a JOIN users u") && c.params[0] === 3));
  assert.deepEqual(audited(db), ["organisation.deactivated"]);
});

test("stopping following a range keeps its row: the last day becomes yesterday", async () => {
  const db = scriptedDb((sql) => {
    if (isSessionQuery(sql)) return [sessionRow(7, true, 1)];
    if (sql.startsWith("SELECT ra.id, ra.side, ra.level, u.email FROM range_access")) return [{ id: 40, side: "adviser", level: "contributor", email: "cgp@x.fr" }];
    return [];
  });
  const res = await call(db, "/api/admin/ranges/5/followers/9/remove", post({}, asUser));
  assert.equal(res.status, 204);
  assert.ok(!db.changes.some((c) => c.sql.startsWith("DELETE FROM range_access")));
  const update = db.changes.find((c) => c.sql.startsWith("UPDATE range_access SET ends_on"))!;
  assert.match(String(update.params[0]), /^\d{4}-\d{2}-\d{2}$/);
  assert.deepEqual(update.params.slice(1), [7, 40]);
  assert.deepEqual(audited(db), ["range.follower_removed"]);
});

// --- Documents: upload, antivirus, download

// A real folder for the files, the EICAR-only scanner, and a user whose access to fund 5 is `level`
async function withFiles(run: (files: Files) => Promise<void>) {
  const dir = await mkdtemp(join(tmpdir(), "overlook-api-"));
  try {
    await run({ storage: await createStorage(dir), scanner: eicarOnlyScanner });
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}
const documentDb = (level: string | null, document?: Record<string, unknown>) =>
  scriptedDb((sql) => {
    if (isSessionQuery(sql)) return [sessionRow(7, false)];
    if (sql.includes("FROM funds f LEFT JOIN fund_ranges")) return [{ id: 5, name: "Fonds A", active: 1, side: level ? "adviser" : null, level }];
    if (sql.startsWith("SELECT LAST_INSERT_ID()")) return [{ id: 31 }];
    if (sql.startsWith("SELECT fund_id, request_id, uploaded_by")) return document ? [document] : [];
    // The conseil an attachment belongs to (access.ts visibleRequests): seen with an access to its range
    if (sql.startsWith("SELECT r.id FROM requests r WHERE r.id = ?")) return level ? [{ id: 8 }] : [];
    return [];
  });
const upload = (name: string, content: string | Buffer, fund = 5): RequestInit & { path: string } => ({
  path: `/api/documents?fund=${fund}&name=${encodeURIComponent(name)}`,
  method: "POST",
  headers: { "content-type": "application/octet-stream", origin: publicUrl, ...asUser },
  body: new Uint8Array(typeof content === "string" ? Buffer.from(content) : content),
});
const send = (db: Db, files: Files, request: RequestInit & { path: string }) => call(db, request.path, request, files);

test("a contributor uploads a PDF: kept, recorded, audited", async () => {
  await withFiles(async (files) => {
    const db = documentDb("contributor");
    const res = await send(db, files, upload("Lettre T3.pdf", "%PDF-1.7 contenu"));
    assert.deepEqual(res.status, 201);
    assert.deepEqual(res.body, { id: 31, name: "Lettre T3.pdf", size: 16, contentType: "application/pdf" });
    const insert = db.changes.find((c) => c.sql.startsWith("INSERT INTO documents"))!;
    assert.deepEqual(insert.params.slice(0, 4), [5, "Lettre T3.pdf", "application/pdf", 16]);
    assert.match(String(insert.params[5]), /^[0-9a-f]{64}$/); // SHA-256
    assert.deepEqual(audited(db), ["document.uploaded"]);
  });
});

test("an upload is refused when its format, its content or the antivirus says no", async () => {
  await withFiles(async (files) => {
    const exe = await send(documentDb("contributor"), files, upload("outil.exe", "MZ"));
    const renamed = await send(documentDb("contributor"), files, upload("facture.pdf", "MZ\u0090 not a pdf"));
    assert.deepEqual([exe.status, exe.body], [400, { error: "file_type_not_allowed" }]);
    assert.deepEqual([renamed.status, renamed.body], [400, { error: "file_content_mismatch" }]);

    const db = documentDb("contributor");
    const eicar = "X5O!P%@AP[4\\PZX54(P^)7CC)7}$EICAR-STANDARD-ANTIVIRUS-TEST-FILE!$H+H*";
    const infected = await send(db, files, upload("rapport.csv", eicar));
    assert.deepEqual([infected.status, infected.body], [422, { error: "file_infected" }]);
    assert.ok(!db.changes.some((c) => c.sql.startsWith("INSERT INTO documents")));
    const blocked = db.changes.find((c) => c.params[2] === "document.blocked")!;
    assert.equal(blocked.params[8], "blocked"); // outcome
  });
});

test("a file the antivirus could not scan to the end is refused too, and said so", async () => {
  const dir = await mkdtemp(join(tmpdir(), "overlook-api-"));
  try {
    // clamd's answer for a file beyond its limits (AlertExceedsMax): a heuristic "signature"
    const tooDeep = { name: "limits", scan: async () => ({ clean: false as const, signature: "Heuristics.Limits.Exceeded.MaxScanSize" }) };
    const db = documentDb("contributor");
    const res = await send(db, { storage: await createStorage(dir), scanner: tooDeep }, upload("Tableau.pdf", "%PDF-1.7 contenu"));
    assert.deepEqual([res.status, res.body], [422, { error: "file_not_scannable" }]);
    assert.ok(!db.changes.some((c) => c.sql.startsWith("INSERT INTO documents")));
    const blocked = db.changes.find((c) => c.params[2] === "document.blocked")!;
    assert.equal(JSON.parse(String(blocked.params[6])).signature, "Heuristics.Limits.Exceeded.MaxScanSize");
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test("no upload with a read-only access, nor on a fund the user cannot see", async () => {
  await withFiles(async (files) => {
    const reader = await send(documentDb("reader"), files, upload("a.pdf", "%PDF-1"));
    const outsider = await send(documentDb(null), files, upload("a.pdf", "%PDF-1"));
    assert.deepEqual([reader.status, outsider.status], [400, 400]);
  });
});

test("a member downloads an attached document as an attachment; the download is recorded", async () => {
  await withFiles(async (files) => {
    const tmp = files.storage.tmpPath();
    await writeFile(tmp, "%PDF-1.7 contenu");
    const key = await files.storage.keep(tmp);
    const document = { fund_id: 5, request_id: 8, uploaded_by: 9, name: "Lettre été.pdf", content_type: "application/pdf", size: 16, sha256: "ab", storage_key: key };

    const db = documentDb("reader", document);
    const res = await call(db, "/api/documents/31", { headers: asUser }, files);
    assert.equal(res.status, 200);
    assert.equal(res.body, "%PDF-1.7 contenu");
    assert.match(res.headers.get("content-disposition") ?? "", /^attachment; filename="Lettre ete.pdf"/);
    assert.equal(res.headers.get("x-content-type-options"), "nosniff");
    assert.deepEqual(audited(db), ["document.downloaded"]);

    const outsider = documentDb(null, document);
    assert.equal((await call(outsider, "/api/documents/31", { headers: asUser }, files)).status, 404);
    assert.deepEqual(denials(outsider), ["not_a_member"]);

    const unattached = documentDb("contributor", { ...document, request_id: null }); // someone else's upload, not sent yet
    assert.equal((await call(unattached, "/api/documents/31", { headers: asUser }, files)).status, 404);
  });
});

test("a download the visitor leaves stops reading the storage", async () => {
  await withFiles(async (files) => {
    // A file that never ends, as a large one read from Azure: 64 KB each time it is asked for more
    const source = new Readable({
      read() {
        this.push(Buffer.alloc(64 * 1024));
      },
    });
    const storage = { ...files.storage, read: () => (setImmediate(() => source.emit("open")), source) };
    const document = { fund_id: 5, request_id: 8, uploaded_by: 9, name: "Gros.pdf", content_type: "application/pdf", size: 1e9, sha256: "ab", storage_key: "0".repeat(64) };
    const server = createApp({ db: documentDb("reader", document), box, mailer: null, publicUrl, files: { ...files, storage } }).listen(0);
    await once(server, "listening");
    try {
      const { port } = server.address() as AddressInfo;
      const leave = new AbortController();
      const res = await fetch(`http://127.0.0.1:${port}/api/documents/31`, { headers: asUser, signal: leave.signal });
      assert.equal(res.status, 200);
      await res.body!.getReader().read(); // the first bytes arrive
      leave.abort(); // the visitor closes the tab
      for (let i = 0; i < 100 && !source.destroyed; i++) await new Promise((r) => setTimeout(r, 20));
      assert.ok(source.destroyed, "the storage stream is destroyed");
    } finally {
      server.close();
    }
  });
});

test("a preview: PDF and images only, recorded as a preview, for the same people as a download", async () => {
  await withFiles(async (files) => {
    const tmp = files.storage.tmpPath();
    await writeFile(tmp, "%PDF-1.7 contenu");
    const key = await files.storage.keep(tmp);
    const pdf = { fund_id: 5, request_id: 8, uploaded_by: 9, name: "Reporting.pdf", content_type: "application/pdf", size: 16, sha256: "ab", storage_key: key };

    const db = documentDb("reader", pdf);
    const res = await call(db, "/api/documents/31?preview=1", { headers: asUser }, files);
    assert.equal(res.status, 200);
    assert.equal(res.body, "%PDF-1.7 contenu");
    assert.match(res.headers.get("content-disposition") ?? "", /^attachment;/); // opened directly: still a download
    assert.deepEqual(audited(db), ["document.previewed"]);

    const word = documentDb("reader", { ...pdf, name: "Note.docx", content_type: "application/vnd.openxmlformats-officedocument.wordprocessingml.document" });
    const refused = await call(word, "/api/documents/31?preview=1", { headers: asUser }, files);
    assert.deepEqual([refused.status, refused.body], [400, { error: "preview_not_available" }]);
    assert.deepEqual(audited(word), []);

    const outsider = documentDb(null, pdf);
    assert.equal((await call(outsider, "/api/documents/31?preview=1", { headers: asUser }, files)).status, 404);

    // A record whose file is not on this disk: said plainly, nothing recorded
    const lost = documentDb("reader", { ...pdf, storage_key: "f".repeat(64) });
    const missing = await call(lost, "/api/documents/31?preview=1", { headers: asUser }, files);
    assert.deepEqual([missing.status, missing.body], [404, { error: "file_missing" }]);
    assert.deepEqual(audited(lost), []);
  });
});

test("a message cannot carry documents that are not the sender's own uploads: nothing is kept", async () => {
  const db = requestDb("manager"); // the fake database changes one row per UPDATE: one of the two is not attachable
  const res = await call(db, "/api/requests/8/messages", post({ body: "Voici les pièces", documents: [31, 32] }, asUser));
  assert.deepEqual([res.status, res.body], [400, { error: "invalid_documents" }]);
  const bad = await call(requestDb("manager"), "/api/requests/8/messages", post({ body: "x", documents: ["31; DROP"] }, asUser));
  assert.deepEqual([bad.status, bad.body], [400, { error: "invalid_documents" }]);
});

// --- Live updates

test("the live connection needs a session", async () => {
  assert.equal((await call(fakeDb(), "/api/stream")).status, 401);
});

test("a reply reaches the open pages of the conseil's members at once", async () => {
  const db = scriptedDb((sql) => {
    if (isSessionQuery(sql)) return [sessionRow(7, false)];
    if (sql.includes("FROM requests r")) {
      return [{ id: 8, fund_id: 5, fund_name: "Fonds A", type: "question", subject: "S", form: null, status: "in_progress", author_id: 9, assigned_to: 7, side: "manager", level: "contributor" }];
    }
    if (sql.includes("FROM funds f LEFT JOIN fund_ranges")) return [{ id: 5, name: "Fonds A", active: 1, side: "manager", level: "contributor" }];
    if (sql.includes("SELECT fa.user_id FROM range_access fa JOIN funds f")) return [{ user_id: 7 }];
    return [];
  });
  const server = createApp({ db, box, mailer: null, publicUrl }).listen(0);
  await once(server, "listening");
  const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  const abort = new AbortController();
  try {
    const stream = await fetch(`${base}/api/stream`, { headers: asUser, signal: abort.signal });
    assert.match(stream.headers.get("content-type") ?? "", /^text\/event-stream/);
    assert.match(stream.headers.get("cache-control") ?? "", /no-transform/); // no proxy compresses (and holds back) the events
    const reader = stream.body!.getReader();
    const decoder = new TextDecoder();
    let received = decoder.decode((await reader.read()).value); // "retry: 3000"

    const reply = await fetch(`${base}/api/requests/8/messages`, post({ body: "Je regarde" }, asUser));
    assert.equal(reply.status, 204);
    while (!received.includes("event: request")) received += decoder.decode((await reader.read()).value);
    assert.match(received, /event: request\ndata: {"id":8}\n\n/); // a hint only, never the message itself
    assert.ok(!received.includes("Je regarde"));
  } finally {
    abort.abort();
    server.closeAllConnections();
    server.close();
  }
});

// --- Notifications

test("the bell counts the requests with something unread, on the conseils the user sees now", async () => {
  const db = scriptedDb((sql) => (isSessionQuery(sql) ? [sessionRow(7, false)] : sql.startsWith("SELECT COUNT(DISTINCT e.request_id) AS unread") ? [{ unread: 2 }] : []));
  const res = await call(db, "/api/notifications/count", { headers: asUser });
  assert.deepEqual([res.status, res.body], [200, { unread: 2 }]);
  const count = db.reads.find((q) => q.sql.startsWith("SELECT COUNT(DISTINCT e.request_id)"))!;
  assert.match(count.sql, /JOIN requests vr ON vr\.id = e\.request_id WHERE n\.user_id = \? AND EXISTS \(SELECT 1 FROM request_funds rf WHERE rf\.request_id = vr\.id AND rf\.fund_id IN \(SELECT f\.id FROM funds f JOIN range_access fa/);
  assert.equal(count.params[0], 7);
});

test("one entry per request, summing up what is new on it", async () => {
  const db = scriptedDb((sql) => {
    if (isSessionQuery(sql)) return [sessionRow(7, false)];
    if (sql.includes("GROUP BY e.request_id")) return [{ request_id: 8, last_id: 40, unread: 6, c0: 0, c1: 5, c2: 1, c3: 0, c4: 0, c5: 0 }];
    if (sql.includes("WHERE n.id IN")) {
      return [{ id: 40, created_at: "2026-11-10 15:00:00", type: "request.message_added", detail: null, request_id: 8, subject: "Frais", fund_id: 5, fund_name: "Fonds A", author_id: 9, author_name: "Anne", author_email: "a@x.fr" }];
    }
    return [];
  });
  const res = await call(db, "/api/notifications?unread=1", { headers: asUser });
  assert.equal(res.status, 200);
  assert.deepEqual(res.body.rows[0].news, { "request.message_added": 5, "request.taken": 1 });
  assert.deepEqual([res.body.rows[0].unread, res.body.rows[0].request, res.body.rows[0].latest.author.name], [6, { id: 8, subject: "Frais" }, "Anne"]);
  assert.match(db.reads.find((q) => q.sql.includes("GROUP BY"))!.sql, /HAVING unread > 0/);
});

test("a user marks only their own notifications read: a request at a time, or all", async () => {
  const db = scriptedDb((sql) => (isSessionQuery(sql) ? [sessionRow(7, false)] : []));
  assert.equal((await call(db, "/api/notifications/requests/8/read", post({}, asUser))).status, 204);
  assert.equal((await call(db, "/api/notifications/read-all", post({}, asUser))).status, 204);
  const [one, all] = db.changes;
  assert.match(one!.sql, /WHERE n\.user_id = \? AND e\.request_id = \? AND n\.read_at IS NULL/);
  assert.deepEqual(one!.params, [7, 8]);
  assert.match(all!.sql, /WHERE user_id = \? AND read_at IS NULL/);
  assert.deepEqual(all!.params, [7]);
  assert.equal((await call(fakeDb(), "/api/notifications/count")).status, 401);
});

test("opening a request marks its notifications read", async () => {
  const db = requestDb("adviser");
  await call(db, "/api/requests/8", { headers: asUser });
  const read = db.changes.find((c) => c.sql.includes("UPDATE notifications n JOIN events e"))!;
  assert.deepEqual(read.params, [7, 8]);
});

// --- Conseils: drafts, internal notes, reopening

test("someone else's draft does not exist for them, not even as a refused access", async () => {
  const db = requestDb("adviser", "draft"); // written by account 9, read by account 7
  const res = await call(db, "/api/requests/8", { headers: asUser });
  assert.deepEqual([res.status, res.body], [404, { error: "not_found" }]);
  assert.deepEqual(denials(db), []);
  const send = await call(requestDb("adviser", "draft"), "/api/requests/8/submit", post({}, asUser));
  assert.equal(send.status, 404);
});

test("advisers never see the internal notes; the manager side does", async () => {
  const adviser = requestDb("adviser");
  await call(adviser, "/api/requests/8", { headers: asUser });
  assert.match(adviser.reads.find((q) => q.sql.includes("FROM messages m"))!.sql, /AND NOT m\.internal/);
  const manager = requestDb("manager");
  await call(manager, "/api/requests/8", { headers: asUser });
  assert.doesNotMatch(manager.reads.find((q) => q.sql.includes("FROM messages m"))!.sql, /NOT m\.internal/);
});

test("internal notes are turned off: refused to both sides, nothing written", async () => {
  const asAdviser = await call(requestDb("adviser"), "/api/requests/8/notes", post({ body: "Entre nous" }, asUser));
  assert.deepEqual([asAdviser.status, asAdviser.body], [409, { error: "not_allowed" }]);
  const db = requestDb("manager");
  const asManager = await call(db, "/api/requests/8/notes", post({ body: "À vérifier avec le risque" }, asUser));
  assert.deepEqual([asManager.status, asManager.body], [409, { error: "not_allowed" }]);
  assert.ok(!db.changes.some((c) => c.sql.includes("INSERT INTO messages")));
  assert.deepEqual(audited(db), []);
});

test("only an administrator reopens a closed conseil, with a reason", async () => {
  const asManager = await call(requestDb("manager", "closed"), "/api/requests/8/reopen", post({ reason: "Erreur" }, asUser));
  assert.equal(asManager.status, 409);
  const noReason = await call(requestDb(null, "closed", true), "/api/requests/8/reopen", post({ reason: " " }, asUser));
  assert.deepEqual([noReason.status, noReason.body], [400, { error: "invalid_reason" }]);
  // Closed by the previous version during a deployment: its closure has no row yet, made now
  const db = requestDb(null, "closed", true);
  assert.equal((await call(db, "/api/requests/8/reopen", post({ reason: "Clôturé par erreur" }, asUser))).status, 204);
  assert.ok(db.changes.some((c) => c.sql.startsWith("INSERT INTO request_closures")));
  const reopened = db.changes.find((c) => c.sql.startsWith("UPDATE request_closures SET reopened_by"))!;
  assert.deepEqual(reopened.params.slice(1), ["Clôturé par erreur", 8]);
  assert.ok(db.changes.some((c) => c.sql.startsWith("UPDATE requests SET status = 'in_progress'")));
  const event = db.changes.find((c) => c.sql.startsWith("INSERT INTO events"))!;
  assert.deepEqual(JSON.parse(String(event.params[4])), { previousOutcome: null, closureId: 8 });
  assert.deepEqual(audited(db), ["request.reopened"]);
});

test("the history shows each step of a closure with its text, kept in the closure, not in the event", async () => {
  const db = scriptedDb((sql) => {
    if (sql.includes("FROM events e LEFT JOIN users u")) {
      return [
        { id: 20, type: "request.close_proposed", detail: JSON.stringify({ outcome: "followed", closureId: 3 }), created_at: new Date(), author_id: 4, author_name: "Gérant", author_email: "g@x.fr" },
        { id: 21, type: "request.close_contested", detail: JSON.stringify({ outcome: "followed", closureId: 3 }), created_at: new Date(), author_id: 7, author_name: "Conseiller", author_email: "c@x.fr" },
      ];
    }
    if (sql.startsWith("SELECT id, conclusion, contest_reason, reopen_reason FROM request_closures")) {
      return [{ id: 3, conclusion: "Ordre passé le 12/11", contest_reason: "L'ordre n'a pas été passé", reopen_reason: null }];
    }
    return requestAnswer("adviser", "in_progress")(sql);
  });
  const res = await call(db, "/api/requests/8", { headers: asUser });
  assert.equal(res.status, 200);
  assert.deepEqual(
    res.body.history.map((h: { type: string; detail: { reason: string } }) => [h.type, h.detail.reason]),
    [
      ["request.close_proposed", "Ordre passé le 12/11"],
      ["request.close_contested", "L'ordre n'a pas été passé"],
    ],
  );
});

test("a change of a sent conseil is a new version, with its reason, recorded", async () => {
  const lines = [
    { instrument: "AAPL US", side: "sell", amount: "3 %" },
    { instrument: "Renforcer l'énergie", side: "", amount: "" },
  ];
  const form = { lines };
  const db = scriptedDb((sql) => {
    if (isSessionQuery(sql)) return [sessionRow(7, false)];
    if (sql.includes("FROM requests r")) {
      return [{ id: 8, fund_id: 5, type: "investment_advice", subject: "S", form: "{}", status: "in_progress", author_id: 9, assigned_to: 7, side: "manager", level: "contributor" }];
    }
    if (sql.includes("FROM funds f LEFT JOIN fund_ranges")) return [{ id: 5, name: "Fonds A", active: 1, side: "manager", level: "contributor" }];
    if (sql.startsWith("SELECT COALESCE(MAX(version), 0) AS version")) return [{ version: 1 }];
    return [];
  });
  const noReason = await call(db, "/api/requests/8/amend", post({ form }, asUser));
  assert.deepEqual([noReason.status, noReason.body], [400, { error: "invalid_reason" }]);
  const res = await call(db, "/api/requests/8/amend", post({ form, reason: "3 % au lieu de 2 %" }, asUser));
  assert.equal(res.status, 204);
  const insert = db.changes.find((c) => c.sql.startsWith("INSERT INTO request_versions"))!;
  assert.deepEqual([insert.params[1], insert.params[4], insert.params[5]], [2, "manager", "3 % au lieu de 2 %"]);
  assert.deepEqual(JSON.parse(String(insert.params[2])), { lines });
  assert.ok(db.changes.some((c) => c.sql.startsWith("UPDATE requests SET form")));
  // Changed by the manager side: it now waits for the adviser
  assert.deepEqual(db.changes.find((c) => c.sql.startsWith("UPDATE requests SET status"))!.params, ["waiting_adviser", false, 7, 8]);
  const events = db.changes.filter((c) => c.sql.startsWith("INSERT INTO events")).map((c) => c.params[0]);
  assert.deepEqual(events, ["request.amended", "request.status_changed"]);
  assert.deepEqual(audited(db), ["request.amended"]);
});

test("a former question gets lines like any conseil", async () => {
  const db = requestDb("adviser");
  const res = await call(db, "/api/requests/8/amend", post({ form: { lines: [{ instrument: "X", side: "buy" }] }, reason: "x" }, asUser));
  assert.equal(res.status, 204);
  assert.ok(db.changes.some((c) => c.sql.startsWith("INSERT INTO request_versions")));
});

// --- Publications

// Publication 40 as the database holds it (a draft by account 7 on fund 5, unless told otherwise)
const publicationRow = (extra: Record<string, unknown> = {}) => ({
  id: 40,
  category: "regulatory",
  title: "Changement de prospectus",
  summary: "Les frais baissent.",
  target: "funds",
  organisation_id: null,
  organisation_name: null,
  send_email: 1,
  status: "draft",
  corrects_id: null,
  author_id: 7,
  author_name: "",
  author_email: "u7@b.fr",
  created_at: new Date("2026-11-10T09:00:00Z"),
  updated_at: new Date("2026-11-10T09:00:00Z"),
  published_at: null,
  recipient_count: null,
  withdrawn_at: null,
  withdraw_reason: null,
  withdrawn_by: null,
  withdrawn_by_name: null,
  withdrawn_by_email: null,
  corrected: 0,
  ...extra,
});

// Account 7 (organisation 3); `visible`: whether the visibility rule lets them see publication 40
type PublicationSetup = {
  role?: Role;
  canPublish?: boolean;
  publication?: Record<string, unknown> | null;
  visible?: boolean;
  audience?: number[];
  publishable?: number[];
  inactive?: number[]; // funds deactivated since
  document?: Record<string, unknown>;
};
const publicationDb = ({
  role = "user",
  canPublish = true,
  publication = publicationRow(),
  visible = true,
  audience = [11, 12],
  publishable = [5],
  inactive = [],
  document,
}: PublicationSetup = {}) =>
  scriptedDb((sql, params) => {
    if (sql.startsWith("SELECT id FROM funds WHERE id IN")) return params.filter((id) => !inactive.includes(Number(id))).map((id) => ({ id }));
    if (isSessionQuery(sql)) return [sessionRow(7, role, 3, canPublish)];
    if (sql.includes("FROM publications p") && sql.includes("WHERE p.id = ?")) return visible && publication ? [publication] : [];
    if (sql === "SELECT id FROM publications WHERE id = ?") return publication ? [{ id: 40 }] : [];
    if (sql.startsWith("SELECT u.id FROM users u LEFT JOIN organisations o")) return audience.map((id) => ({ id }));
    if (sql.startsWith("SELECT f.id, f.name FROM funds f")) return publishable.map((id) => ({ id, name: `Fonds ${id}` }));
    if (sql.startsWith("SELECT fund_id FROM publication_funds")) return [{ fund_id: 5 }];
    if (sql.startsWith("SELECT LAST_INSERT_ID()")) return [{ id: 41 }];
    if (sql.startsWith("SELECT can_publish FROM users")) return [{ can_publish: 0 }];
    if (sql.startsWith("SELECT fund_id, request_id, uploaded_by")) return document ? [document] : [];
    return [];
  });
const newDraft = { category: "regulatory", title: "Changement de prospectus", summary: "Les frais baissent.", target: "funds", fundIds: [5] };

test("publishing is for the accounts an administrator allowed: refused and recorded otherwise", async () => {
  const db = publicationDb({ canPublish: false });
  const res = await call(db, "/api/publications", post(newDraft, asUser));
  assert.deepEqual([res.status, res.body], [403, { error: "publish_not_allowed" }]);
  assert.equal((await call(db, "/api/publications/form", { headers: asUser })).status, 403);
  assert.deepEqual(denials(db), ["publisher_only", "publisher_only"]);
  assert.ok(!db.changes.some((c) => c.sql.startsWith("INSERT INTO publications")));
});

test("a publisher writes a draft for the funds they manage, not for others", async () => {
  const db = publicationDb();
  const res = await call(db, "/api/publications", post(newDraft, asUser));
  assert.deepEqual([res.status, res.body], [201, { id: 41 }]);
  const insert = db.changes.find((c) => c.sql.startsWith("INSERT INTO publications"))!;
  assert.deepEqual(insert.params, ["regulatory", "Changement de prospectus", "Les frais baissent.", null, "funds", null, true, null, 7]);
  assert.deepEqual(db.changes.find((c) => c.sql.startsWith("INSERT INTO publication_funds"))!.params, [41, 5]);
  assert.deepEqual(audited(db), ["publication.created"]);

  const other = await call(publicationDb(), "/api/publications", post({ ...newDraft, fundIds: [6] }, asUser));
  assert.deepEqual([other.status, other.body], [400, { error: "invalid_target" }]);
});

test("the feed goes through the visibility rule of the publications", async () => {
  const db = publicationDb({ canPublish: false });
  const res = await call(db, "/api/publications", { headers: asUser });
  assert.deepEqual(res.body, { rows: [], more: false });
  const feed = db.reads.find((r) => r.sql.includes("FROM publications p LEFT JOIN publication_recipients r"))!;
  assert.match(feed.sql, /p\.status = 'published' AND \(p\.author_id = \? OR/);
  assert.match(feed.sql, /EXISTS \(SELECT 1 FROM publication_funds pf/);
  assert.equal((await call(db, "/api/publications?category=advert", { headers: asUser })).status, 400);
});

test("the feed filters on a range: the publications targeted at one of its funds", async () => {
  const db = publicationDb({ canPublish: false });
  assert.equal((await call(db, "/api/publications?range=8", { headers: asUser })).status, 200);
  const feed = db.reads.find((r) => r.sql.includes("FROM publications p LEFT JOIN publication_recipients r"))!;
  assert.match(feed.sql, /p\.target = 'funds' AND EXISTS \(SELECT 1 FROM publication_funds x JOIN funds xf ON xf\.id = x\.fund_id WHERE x\.publication_id = p\.id AND xf\.range_id = \?\)/);
  assert.equal(feed.params.at(-1), 8);
  assert.equal((await call(db, "/api/publications?range=abc", { headers: asUser })).status, 400);
});

test("the editor offers the funds the publisher manages, each with its range (the form offers ranges)", async () => {
  const db = scriptedDb((sql, params) => {
    if (isSessionQuery(sql)) return [sessionRow(7, "user", 3, true)];
    if (sql.startsWith("SELECT f.id, f.name FROM funds f")) return [{ id: 5, name: "Balanced" }, { id: 6, name: "Sans gamme" }];
    if (sql.startsWith("SELECT f.id AS fund_id, r.id, r.name FROM funds f JOIN fund_ranges r")) {
      assert.deepEqual(params, [5, 6]);
      return [{ fund_id: 5, id: 8, name: "Horizon" }];
    }
    return [];
  });
  const res = await call(db, "/api/publications/form", { headers: asUser });
  assert.equal(res.status, 200);
  assert.deepEqual(res.body.funds, [
    { id: 5, name: "Balanced", range: { id: 8, name: "Horizon" } },
    { id: 6, name: "Sans gamme", range: null },
  ]);
});

test("the feed gives each publication its photos (its images), the other documents apart", async () => {
  const db = scriptedDb((sql, params) => {
    if (isSessionQuery(sql)) return [sessionRow(7, false)];
    if (sql.includes("FROM publications p LEFT JOIN publication_recipients r")) return [publicationRow({ status: "published", target: "all", author_id: 8, read_at: null })];
    if (sql.includes("FROM documents") && sql.includes("content_type IN")) {
      assert.deepEqual(params, [40, "image/jpeg", "image/png"]); // images only
      return [{ publication_id: 40, id: 91, name: "graphique.png", content_type: "image/png", size: "2048" }];
    }
    return [];
  });
  const res = await call(db, "/api/publications", { headers: asUser });
  assert.equal(res.status, 200);
  assert.deepEqual(res.body.rows[0].photos, [{ id: 91, name: "graphique.png", contentType: "image/png", size: 2048 }]);
  assert.equal(res.body.rows[0].read, false);
});

test("a publication the user cannot see answers 404, and the attempt is recorded", async () => {
  const db = publicationDb({ visible: false, publication: publicationRow({ status: "published", author_id: 8 }) });
  assert.equal((await call(db, "/api/publications/40", { headers: asUser })).status, 404);
  assert.deepEqual(denials(db), ["not_a_reader"]);
  const missing = publicationDb({ publication: null });
  assert.equal((await call(missing, "/api/publications/40", { headers: asUser })).status, 404);
  assert.deepEqual(denials(missing), []);
});

test("a reader opens a publication: the reading is recorded, the figures are not theirs", async () => {
  const db = publicationDb({ canPublish: false, publication: publicationRow({ status: "published", author_id: 8 }) });
  const res = await call(db, "/api/publications/40", { headers: asUser });
  assert.equal(res.status, 200);
  assert.equal(res.body.read, true);
  assert.equal(res.body.stats, null);
  assert.deepEqual(res.body.actions, { edit: false, delete: false, publish: false, withdraw: false, correct: false });
  const read = db.changes.find((c) => c.sql.startsWith("UPDATE publication_recipients SET read_at"))!;
  assert.deepEqual(read.params, [40, 7]);
  assert.deepEqual(audited(db), ["publication.viewed"]);
  // Among the recipients written at publication (the fake changes one row): no row of their own
  assert.ok(!db.changes.some((c) => c.sql.startsWith("INSERT IGNORE INTO publication_recipients")));
});

test("publishing writes the recipients reached today, the event and the audit row", async () => {
  const db = publicationDb();
  const res = await call(db, "/api/publications/40/publish", post({}, asUser));
  assert.deepEqual([res.status, res.body], [200, { recipients: 2 }]);
  const update = db.changes.find((c) => c.sql.startsWith("UPDATE publications SET status = 'published'"))!;
  assert.deepEqual(update.params, [2, 40]);
  const recipients = db.changes.find((c) => c.sql.startsWith("INSERT INTO publication_recipients"))!;
  assert.deepEqual(recipients.params, [40, 11, "pending", 40, 12, "pending"]);
  const event = db.changes.find((c) => c.sql.startsWith("INSERT INTO events"))!;
  assert.match(event.sql, /'publication\.published', NULL, NULL/);
  assert.deepEqual(audited(db), ["publication.published"]);
});

test("a publication that would reach nobody is not published", async () => {
  const db = publicationDb({ audience: [] });
  const res = await call(db, "/api/publications/40/publish", post({}, asUser));
  assert.deepEqual([res.status, res.body], [400, { error: "no_recipients" }]);
  assert.ok(!db.changes.some((c) => c.sql.startsWith("UPDATE publications")));
});

test("someone else's draft cannot be published, even by an administrator", async () => {
  const db = publicationDb({ role: "admin", publication: publicationRow({ author_id: 8 }) });
  const res = await call(db, "/api/publications/40/publish", post({}, asUser));
  assert.deepEqual([res.status, res.body], [409, { error: "not_allowed" }]);
});

test("a correction: by its author only, for the same funds, as long as they still manage them", async () => {
  const published = publicationRow({ status: "published" });
  const correction = { ...newDraft, target: "all", correctsId: 40 }; // the target sent is ignored

  const db = publicationDb({ publication: published });
  const res = await call(db, "/api/publications", post(correction, asUser));
  assert.deepEqual([res.status, res.body], [201, { id: 41 }]);
  const insert = db.changes.find((c) => c.sql.startsWith("INSERT INTO publications"))!;
  assert.deepEqual([insert.params[4], insert.params[7]], ["funds", 40]);
  assert.deepEqual(db.changes.find((c) => c.sql.startsWith("INSERT INTO publication_funds"))!.params, [41, 5]);

  // Someone else's publication: neither a colleague nor an administrator corrects it
  for (const setup of [{}, { role: "admin" as const }]) {
    const other = await call(publicationDb({ ...setup, publication: publicationRow({ status: "published", author_id: 8 }) }), "/api/publications", post(correction, asUser));
    assert.deepEqual([other.status, other.body], [400, { error: "invalid_correction" }]);
  }
  // The author no longer manages the fund (taken off the range, moved to another organisation)
  const left = await call(publicationDb({ publication: published, publishable: [] }), "/api/publications", post(correction, asUser));
  assert.deepEqual([left.status, left.body], [400, { error: "invalid_target" }]);
  // A fund deactivated since reaches no one: it does not stop the correction
  const closed = await call(publicationDb({ publication: published, publishable: [], inactive: [5] }), "/api/publications", post(correction, asUser));
  assert.equal(closed.status, 201);
});

test("the audience preview counts only a target the publisher may reach", async () => {
  const mine = await call(publicationDb(), "/api/publications/audience?target=funds&funds=5", { headers: asUser });
  assert.deepEqual([mine.status, mine.body], [200, { count: 2 }]);
  // A fund they do not manage, or one that does not exist: the same answer, and nothing counted
  for (const funds of ["9", "5,9", "999999"]) {
    const db = publicationDb();
    const other = await call(db, `/api/publications/audience?target=funds&funds=${funds}`, { headers: asUser });
    assert.deepEqual([other.status, other.body], [400, { error: "invalid_target" }]);
    assert.ok(!db.reads.some((r) => r.sql.startsWith("SELECT u.id FROM users u")));
  }
});

test("publishing a correction checks its target again", async () => {
  const draft = publicationRow({ corrects_id: 39 });
  const left = await call(publicationDb({ publication: draft, publishable: [] }), "/api/publications/40/publish", post({}, asUser));
  assert.deepEqual([left.status, left.body], [400, { error: "invalid_target" }]);
  const res = await call(publicationDb({ publication: draft }), "/api/publications/40/publish", post({}, asUser));
  assert.deepEqual([res.status, res.body], [200, { recipients: 2 }]);
});

test("the reading figures and the readers: its author while they manage its funds, administrators, auditors", async () => {
  const published = publicationRow({ status: "published" });
  const author = await call(publicationDb({ publication: published }), "/api/publications/40", { headers: asUser });
  assert.notEqual(author.body.stats, null);
  assert.equal((await call(publicationDb({ publication: published }), "/api/publications/40/readers", { headers: asUser })).status, 200);

  // Taken off the range: their publication stays, the figures and the names of its readers go
  const db = publicationDb({ publication: published, publishable: [] });
  const left = await call(db, "/api/publications/40", { headers: asUser });
  assert.deepEqual([left.status, left.body.stats], [200, null]);
  const readers = await call(db, "/api/publications/40/readers", { headers: asUser });
  assert.deepEqual([readers.status, readers.body], [403, { error: "author_only" }]);
  assert.deepEqual(denials(db), ["author_only"]);

  // A publication for everyone or an organisation: no range to leave
  const all = await call(publicationDb({ publication: publicationRow({ status: "published", target: "all" }), publishable: [] }), "/api/publications/40", { headers: asUser });
  assert.notEqual(all.body.stats, null);
  const auditor = await call(publicationDb({ role: "auditor", publication: publicationRow({ status: "published", author_id: 8 }) }), "/api/publications/40/readers", {
    headers: asUser,
  });
  assert.equal(auditor.status, 200);
});

test("withdrawing: its author or an administrator, with a reason; e-mails not sent yet stay unsent", async () => {
  const published = publicationRow({ status: "published", author_id: 8 });
  const colleague = await call(publicationDb({ publication: published }), "/api/publications/40/withdraw", post({ reason: "Erreur" }, asUser));
  assert.deepEqual([colleague.status, colleague.body], [409, { error: "not_allowed" }]);
  const noReason = await call(publicationDb({ role: "admin", publication: published }), "/api/publications/40/withdraw", post({}, asUser));
  assert.deepEqual([noReason.status, noReason.body], [400, { error: "invalid_reason" }]);

  const db = publicationDb({ role: "admin", publication: published });
  assert.equal((await call(db, "/api/publications/40/withdraw", post({ reason: "Chiffres erronés" }, asUser))).status, 204);
  assert.deepEqual(db.changes.find((c) => c.sql.startsWith("UPDATE publications SET status = 'withdrawn'"))!.params, [7, "Chiffres erronés", 40]);
  assert.ok(db.changes.some((c) => c.sql.includes("SET email_status = 'skipped'")));
  assert.deepEqual(audited(db), ["publication.withdrawn"]);
});

test("an auditor reads the publications and publishes nothing", async () => {
  const db = publicationDb({ role: "auditor", canPublish: true });
  assert.equal((await call(db, "/api/publications/manage", { headers: asUser })).status, 200);
  const res = await call(db, "/api/publications/40/publish", post({}, asUser));
  assert.deepEqual([res.status, res.body], [403, { error: "read_only" }]);
});

test("an administrator allows an account to publish: recorded", async () => {
  const db = publicationDb({ role: "admin" });
  const res = await call(db, "/api/admin/users/9/can-publish", post({ canPublish: true }, asUser));
  assert.equal(res.status, 204);
  assert.deepEqual(db.changes.find((c) => c.sql.startsWith("UPDATE users SET can_publish"))!.params, [true, 9]);
  assert.deepEqual(audited(db), ["user.publish_granted"]);
});

test("an administrator renames an account: recorded; the same name changes nothing", async () => {
  const renameDb = () =>
    scriptedDb((sql) => (isSessionQuery(sql) ? [sessionRow(7, true)] : sql.startsWith("SELECT name FROM users WHERE id = ?") ? [{ name: "S. Martin" }] : []));
  const db = renameDb();
  const res = await call(db, "/api/admin/users/9/name", post({ name: "  Sophie   Martin " }, asUser));
  assert.equal(res.status, 204);
  assert.deepEqual(db.changes.find((c) => c.sql.startsWith("UPDATE users SET name"))!.params, ["Sophie Martin", 9]);
  const entry = db.changes.find((c) => c.params[2] === "user.renamed")!;
  assert.deepEqual(JSON.parse(String(entry.params[6])), { before: "S. Martin", after: "Sophie Martin" });

  const same = renameDb();
  assert.equal((await call(same, "/api/admin/users/9/name", post({ name: "S. Martin" }, asUser))).status, 204);
  assert.deepEqual(same.changes, []);

  const empty = await call(renameDb(), "/api/admin/users/9/name", post({ name: "   " }, asUser));
  assert.deepEqual([empty.status, empty.body], [400, { error: "invalid_name" }]);
  const missing = await call(scriptedDb((sql) => (isSessionQuery(sql) ? [sessionRow(7, true)] : [])), "/api/admin/users/99/name", post({ name: "X" }, asUser));
  assert.deepEqual([missing.status, missing.body], [404, { error: "not_found" }]);
});

test("a user unsubscribes from the publication e-mails: recorded", async () => {
  const db = publicationDb({ canPublish: false });
  assert.equal((await call(db, "/api/profile/newsletter", post({ subscribed: false }, asUser))).status, 204);
  assert.deepEqual(db.changes.find((c) => c.sql.startsWith("UPDATE users SET newsletter_opt_out"))!.params, [true, 7, false]);
  assert.deepEqual(audited(db), ["user.newsletter_unsubscribed"]);
  const bad = await call(db, "/api/profile/newsletter", post({ subscribed: "non" }, asUser));
  assert.deepEqual([bad.status, bad.body], [400, { error: "invalid_value" }]);
});

test("a user turns off the e-mails about conseils: recorded", async () => {
  const db = publicationDb({ canPublish: false });
  assert.equal((await call(db, "/api/profile/request-emails", post({ subscribed: false }, asUser))).status, 204);
  assert.deepEqual(db.changes.find((c) => c.sql.startsWith("UPDATE users SET request_email_opt_out"))!.params, [true, 7, false]);
  assert.deepEqual(audited(db), ["user.request_emails_unsubscribed"]);
  const bad = await call(db, "/api/profile/request-emails", post({ subscribed: 1 }, asUser));
  assert.deepEqual([bad.status, bad.body], [400, { error: "invalid_value" }]);
});

test("a publication's document: uploaded by a publisher, downloaded by its readers only", async () => {
  await withFiles(async (files) => {
    const forPublication = { ...upload("Lettre.pdf", "%PDF-1.7"), path: "/api/documents?for=publication&name=Lettre.pdf" };
    const refused = publicationDb({ canPublish: false });
    assert.equal((await send(refused, files, forPublication)).status, 403);
    assert.deepEqual(denials(refused), ["publisher_only"]);
    const db = publicationDb();
    assert.equal((await send(db, files, forPublication)).status, 201);
    assert.equal(db.changes.find((c) => c.sql.startsWith("INSERT INTO documents"))!.params[0], null); // no fund

    const tmp = files.storage.tmpPath();
    await writeFile(tmp, "%PDF-1.7");
    const key = await files.storage.keep(tmp);
    const document = { fund_id: null, request_id: null, uploaded_by: 8, name: "Lettre.pdf", content_type: "application/pdf", size: 8, sha256: "ab", storage_key: key, publication_id: 40 };
    const reader = publicationDb({ canPublish: false, document });
    assert.equal((await call(reader, "/api/documents/31", { headers: asUser }, files)).status, 200);
    const outsider = publicationDb({ canPublish: false, document, visible: false });
    assert.equal((await call(outsider, "/api/documents/31", { headers: asUser }, files)).status, 404);
    assert.deepEqual(denials(outsider), ["not_a_reader"]);
  });
});

// --- Official documents (docs/roles-and-rights.md)

// User 7 on fund 5, on `side` (null: not following it), one of its lead managers when `lead`;
// the uploaded file 70, official document 90 (category 2) in force
const officialDb = (side: string | null, lead = false, role: Role = "user") =>
  scriptedDb((sql, params) => {
    if (isSessionQuery(sql)) return [sessionRow(7, role, role === "user" ? 3 : null)];
    if (sql.includes("FROM funds f LEFT JOIN fund_ranges")) return [{ id: 5, name: "Fonds A", active: 1, side, level: side ? "contributor" : null }];
    if (sql.startsWith("SELECT fa.is_lead FROM range_access fa")) return [{ is_lead: lead ? 1 : 0 }];
    if (sql.startsWith("SELECT d.id, d.name FROM documents d")) return [{ id: params[0], name: "kid-part-a.pdf" }];
    if (sql.startsWith("SELECT id, name FROM document_categories WHERE fund_id IS NULL AND is_default")) return [{ id: 7, name: "Autres" }];
    if (sql.startsWith("SELECT id, name FROM document_categories WHERE id = ?")) return [{ id: params[0], name: "DIC PRIIPs (KID)" }];
    if (sql.startsWith("SELECT LAST_INSERT_ID()")) return [{ id: 91 }];
    if (sql.startsWith("SELECT id, category_id, share_class_id, title, as_of, document_id, archived_at FROM official_documents")) {
      return [{ id: 90, category_id: 2, share_class_id: null, title: "DIC", as_of: "2026-11-01", document_id: 70, archived_at: null }];
    }
    if (sql.startsWith("SELECT category_id FROM official_documents")) return [{ category_id: 2 }];
    return [];
  });

test("official documents: only the managers following the fund publish; an adviser is refused, and recorded", async () => {
  const adviser = officialDb("adviser");
  const res = await call(adviser, "/api/funds/5/official-documents", post({ items: [{ documentId: 70 }] }, asUser));
  assert.deepEqual([res.status, res.body], [403, { error: "manager_only" }]);
  assert.deepEqual(denials(adviser), ["manager_only"]);
  assert.ok(!adviser.changes.some((c) => c.sql.startsWith("INSERT INTO official_documents")));
  const outsider = officialDb(null);
  assert.equal((await call(outsider, "/api/funds/5/official-documents", { headers: asUser })).status, 404);
  assert.deepEqual(denials(outsider), ["not_a_member"]);
});

test("publishing: the sender's own unattached file; without a category it goes to Autres; audited, with a business event", async () => {
  const db = officialDb("manager");
  const res = await call(db, "/api/funds/5/official-documents", post({ items: [{ documentId: 70, asOf: "2026-11-01" }] }, asUser));
  assert.deepEqual([res.status, res.body], [201, { ids: [91] }]);
  const file = db.reads.find((q) => q.sql.startsWith("SELECT d.id, d.name FROM documents d"))!;
  assert.deepEqual(file.params, [70, 5, 7]); // this file, on this fund, uploaded by the sender
  assert.match(file.sql, /d\.request_id IS NULL AND d\.publication_id IS NULL\s+AND NOT EXISTS \(SELECT 1 FROM official_documents/);
  const insert = db.changes.find((c) => c.sql.startsWith("INSERT INTO official_documents"))!;
  assert.deepEqual(insert.params, [5, 7, null, 70, "kid-part-a.pdf", "2026-11-01", null, 7]); // category 7: Autres; title: the file's name
  assert.deepEqual(audited(db), ["official_document.published"]);
  const published = db.changes.find((c) => c.sql.startsWith("INSERT INTO events"))!;
  assert.equal(published.params[0], "official_document.published");
  assert.deepEqual(JSON.parse(String(published.params[3])), { officialDocumentId: 91, documentId: 70, categoryId: 7, shareClassId: null });

  const bad = await call(officialDb("manager"), "/api/funds/5/official-documents", post({ items: [{ documentId: 70, asOf: "31/10/2026" }] }, asUser));
  assert.deepEqual([bad.status, bad.body], [400, { error: "invalid_document_date" }]);
});

test("moving a document to another category: the fund's lead managers and the administrators only", async () => {
  const manager = officialDb("manager");
  const refused = await call(manager, "/api/funds/5/official-documents/90", post({ categoryId: 3 }, asUser));
  assert.deepEqual([refused.status, refused.body], [403, { error: "organise_only" }]);
  assert.ok(!manager.changes.some((c) => c.sql.startsWith("UPDATE official_documents")));

  const title = officialDb("manager");
  assert.equal((await call(title, "/api/funds/5/official-documents/90", post({ title: "DIC part A" }, asUser))).status, 204);
  assert.deepEqual(title.changes.find((c) => c.sql.startsWith("UPDATE official_documents SET title"))!.params, ["DIC part A", 90]);

  const lead = officialDb("manager", true);
  assert.equal((await call(lead, "/api/funds/5/official-documents/90", post({ categoryId: 3 }, asUser))).status, 204);
  assert.deepEqual(lead.changes.find((c) => c.sql.startsWith("UPDATE official_documents SET category_id"))!.params, [3, 90]);
  const entry = lead.changes.find((c) => c.params[2] === "official_document.updated")!;
  assert.deepEqual(JSON.parse(String(entry.params[6])), { before: { categoryId: 2 }, after: { categoryId: 3 } });

  const admin = officialDb(null, false, "admin"); // sees the fund without following it
  assert.equal((await call(admin, "/api/funds/5/official-documents/90", post({ categoryId: 3 }, asUser))).status, 204);
  // An administrator moves a document, never changes what it says: title, date, share class are the managers'
  const retitled = officialDb(null, false, "admin");
  const refusedTitle = await call(retitled, "/api/funds/5/official-documents/90", post({ categoryId: 3, title: "Autre titre" }, asUser));
  assert.deepEqual([refusedTitle.status, refusedTitle.body], [403, { error: "manager_only" }]);
  assert.ok(!retitled.changes.some((c) => c.sql.startsWith("UPDATE official_documents")));
  assert.equal((await call(officialDb(null, false, "admin"), "/api/funds/5/official-documents", post({ items: [{ documentId: 70 }] }, asUser))).status, 403);
});

test("replacing a document: the new version takes its category, the old one is archived and linked", async () => {
  const db = officialDb("manager");
  const res = await call(db, "/api/funds/5/official-documents/90/replace", post({ documentId: 71, title: "DIC part A" }, asUser));
  assert.deepEqual([res.status, res.body], [201, { id: 91 }]);
  const insert = db.changes.find((c) => c.sql.startsWith("INSERT INTO official_documents"))!;
  assert.deepEqual([insert.params[1], insert.params[3], insert.params[4], insert.params[6]], [2, 71, "DIC part A", 90]);
  assert.deepEqual(db.changes.find((c) => c.sql.startsWith("UPDATE official_documents SET archived_at"))!.params, [7, 90]);
  assert.deepEqual(audited(db), ["official_document.replaced"]);
  assert.deepEqual(
    db.changes.filter((c) => c.sql.startsWith("INSERT INTO events")).map((c) => c.params[0]),
    ["official_document.published", "official_document.archived"],
  );
});

test("the archives: the managers see them; an adviser asking for them gets the documents in force only", async () => {
  const adviser = officialDb("adviser");
  const seen = await call(adviser, "/api/funds/5/official-documents?archived=1", { headers: asUser });
  assert.deepEqual([seen.body.canDeposit, seen.body.canOrganise, seen.body.seesArchived], [false, false, false]);
  assert.match(adviser.reads.find((q) => q.sql.includes("FROM official_documents od JOIN documents d"))!.sql, /AND od\.archived_at IS NULL/);
  const manager = officialDb("manager", true);
  const all = await call(manager, "/api/funds/5/official-documents?archived=1", { headers: asUser });
  assert.deepEqual([all.body.canDeposit, all.body.canOrganise, all.body.seesArchived], [true, true, true]);
  assert.doesNotMatch(manager.reads.find((q) => q.sql.includes("FROM official_documents od JOIN documents d"))!.sql, /archived_at IS NULL/);
});

test("a fund's own categories: created by its lead managers; a name already used is refused", async () => {
  assert.deepEqual((await call(officialDb("manager"), "/api/funds/5/document-categories", post({ name: "Lettres aux porteurs" }, asUser))).body, {
    error: "organise_only",
  });
  const lead = officialDb("manager", true);
  const res = await call(lead, "/api/funds/5/document-categories", post({ name: " Lettres  aux porteurs " }, asUser));
  assert.deepEqual([res.status, res.body], [201, { id: 91 }]);
  assert.deepEqual(lead.changes.find((c) => c.sql.startsWith("INSERT INTO document_categories"))!.params, [5, "Lettres aux porteurs", 7]);
  assert.deepEqual(audited(lead), ["document_category.created"]);

  // The same answers, plus a common category already named so
  const takenDb = officialDb("manager", true);
  const rows = takenDb.rows;
  takenDb.rows = (async (sql: string, params?: unknown[]) =>
    sql.startsWith("SELECT id FROM document_categories WHERE name = ?") ? [{ id: 4 }] : rows(sql, params)) as typeof takenDb.rows;
  const again = await call(takenDb, "/api/funds/5/document-categories", post({ name: "Prospectus" }, asUser));
  assert.deepEqual([again.status, again.body], [409, { error: "category_taken" }]);
});

test("common categories: Autres is never deactivated; moving one renumbers their order", async () => {
  const categories = [
    { id: 1, name: "Prospectus", position: 10, active: 1, is_default: 0 },
    { id: 2, name: "DIC PRIIPs (KID)", position: 20, active: 1, is_default: 0 },
  ];
  const adminDb = () =>
    scriptedDb((sql) => {
      if (isSessionQuery(sql)) return [sessionRow(7, true)];
      if (sql.startsWith("SELECT id, name, position, active, is_default FROM document_categories WHERE id = ?")) {
        return [{ id: 7, name: "Autres", position: 1000, active: 1, is_default: 1 }];
      }
      if (sql.startsWith("SELECT id, name, position, active, is_default FROM document_categories WHERE fund_id IS NULL AND NOT is_default")) return categories;
      return [];
    });
  const autres = await call(adminDb(), "/api/admin/document-categories/7", post({ active: false }, asUser));
  assert.deepEqual([autres.status, autres.body], [400, { error: "default_category" }]);

  const db = adminDb();
  assert.equal((await call(db, "/api/admin/document-categories/2/move", post({ direction: "up" }, asUser))).status, 204);
  assert.deepEqual(
    db.changes.filter((c) => c.sql.startsWith("UPDATE document_categories SET position")).map((c) => c.params),
    [
      [10, 2],
      [20, 1],
    ],
  );
  assert.deepEqual(audited(db), ["document_category.moved"]);
  assert.equal((await call(signedIn(false), "/api/admin/document-categories", post({ name: "X" }, asUser))).status, 403);
});
