import { test } from "node:test";
import assert from "node:assert/strict";
import { once } from "node:events";
import type { AddressInfo } from "node:net";
import express from "express";
import type { Db } from "./db.ts";
import { createHub } from "./live.ts";
import { streamRoutes } from "./routes/stream.ts";
import type { SessionUser } from "./sessions.ts";

const user = (id: number, extra: Partial<SessionUser> = {}): SessionUser => ({
  id,
  email: `u${id}@b.fr`,
  name: "",
  isAdmin: false,
  isAuditor: false,
 
  organisationId: null,
  canPublish: false,
  ...extra,
});

// The conseil's current members, as the database would answer
const members = (ids: number[]): Db & { queries: string[] } => {
  const queries: string[] = [];
  const db: Db & { queries: string[] } = {
    queries,
    rows: async <T>(sql: string) => {
      queries.push(sql);
      return ids.map((user_id) => ({ user_id })) as T[];
    },
    run: async () => 0,
    tx: (work) => work(db),
  };
  return db;
};

test("live updates go to the conseil's current members (its funds' range), administrators and auditors only", async () => {
  const hub = createHub();
  const received: string[] = [];
  const listen = (name: string, u: SessionUser) => hub.add({ user: u, send: (event, data) => received.push(`${name} ${event} ${JSON.stringify(data)}`) });
  listen("member", user(7));
  listen("outsider", user(8));
  listen("admin", user(9, { isAdmin: true }));
  listen("auditor", user(10, { isAuditor: true }));

  const db = members([7]);
  await hub.publish(db, { type: "request", id: 42 });
  assert.deepEqual(received, ['member request {"id":42}', 'admin request {"id":42}', 'auditor request {"id":42}']);
  assert.match(db.queries[0]!, /rf\.request_id = \? AND f\.active AND \(fa\.starts_on <= '/); // current access only
  // Account and organisation active: an organisation deactivated keeps its people's range access
  assert.match(db.queries[0]!, /AND u\.active AND \(o\.id IS NULL OR o\.active\)/);
});

test("the stream ends at the next heartbeat once its session no longer holds", async () => {
  let holds = true;
  const db: Db = {
    rows: async <T>() => (holds ? [{ 1: 1 }] : []) as T[],
    run: async () => 0,
    tx: (work) => work(db),
  };
  const hub = createHub();
  const app = express();
  app.use((_req, res, next) => {
    res.locals.user = user(7);
    next();
  });
  app.use("/stream", streamRoutes(db, hub, 50));
  const server = app.listen(0);
  await once(server, "listening");
  try {
    const { port } = server.address() as AddressInfo;
    const res = await fetch(`http://127.0.0.1:${port}/stream`, { headers: { cookie: "__Host-session=abc" }, signal: AbortSignal.timeout(3000) });
    assert.equal(res.status, 200);
    assert.equal(hub.count(), 1);
    holds = false; // signed out, expired, or deactivated
    assert.match(await res.text(), /retry: 3000/); // the server ended the stream
    assert.equal(hub.count(), 0);
  } finally {
    server.close();
  }
});

test("nobody listening: no query at all", async () => {
  const db = members([7]);
  await createHub().publish(db, { type: "request", id: 42 });
  assert.equal(db.queries.length, 0);
});

test("ten tabs at most per person; a closed connection stops receiving", async () => {
  const hub = createHub();
  const removers = Array.from({ length: 10 }, () => hub.add({ user: user(7), send: () => {} }));
  assert.ok(removers.every(Boolean));
  assert.equal(hub.add({ user: user(7), send: () => {} }), null);
  assert.ok(hub.add({ user: user(8), send: () => {} })); // someone else still can
  removers[0]!();
  assert.equal(hub.count(), 10);
});

test("a connection that fails when written to is dropped", async () => {
  const hub = createHub();
  hub.add({
    user: user(7),
    send: () => {
      throw new Error("socket closed");
    },
  });
  await hub.publish(members([7]), { type: "request", id: 1 });
  assert.equal(hub.count(), 0);
});
