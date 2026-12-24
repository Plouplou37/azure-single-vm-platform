// GET /api/stream: the live connection of a signed-in page (Server-Sent Events, see live.ts).
// The browser's EventSource sends the session cookie and reconnects by itself after a cut
// (deployment, network): the `retry` line tells it to wait 3 seconds.
// The session is checked when the connection opens, then again at each heartbeat: signed out,
// expired, password reset, account or organisation deactivated, the connection ends within
// HEARTBEAT_MS instead of receiving hints for as long as the tab stays open.
import { Router } from "express";
import { readCookie } from "../cookies.ts";
import type { Db } from "../db.ts";
import type { Hub } from "../live.ts";
import { SESSION_COOKIE, sessionHolds } from "../sessions.ts";
import { fail, signedIn, userOf } from "./helpers.ts";

const HEARTBEAT_MS = 25_000; // a comment line now and then: proxies do not close an idle connection

export function streamRoutes(db: Db | null, hub: Hub, heartbeatMs = HEARTBEAT_MS): Router {
  const router = Router();
  router.use(signedIn);

  router.get("/", (req, res) => {
    const user = userOf(res)!;
    res.status(200);
    res.setHeader("content-type", "text/event-stream; charset=utf-8");
    // no-transform: no proxy may compress it (gzip holds the events back until a block fills up;
    // Next.js does it in dev, Caddy would if `encode` were ever turned on)
    res.setHeader("cache-control", "no-store, no-transform");
    res.setHeader("x-accel-buffering", "no");
    res.flushHeaders();

    const remove = hub.add({
      user,
      send: (event, data) => {
        res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
      },
    });
    if (!remove) {
      res.end(); // too many tabs: this one goes without live updates
      return;
    }
    res.write("retry: 3000\n\n");

    const token = readCookie(req, SESSION_COOKIE) ?? "";
    let closed = false;
    const close = () => {
      if (closed) return;
      closed = true;
      clearInterval(heartbeat);
      remove();
    };
    const heartbeat = setInterval(async () => {
      try {
        if (db && !(await sessionHolds(db, token))) {
          close();
          res.end(); // the page reconnects, and gets 401: signed out
          return;
        }
      } catch {
        // database unreachable for a moment: the connection stays, checked again at the next beat
      }
      if (!closed) res.write(": ping\n\n");
    }, heartbeatMs);
    req.on("close", close);
  });

  // Anything else under /api/stream
  router.use((_req, res) => fail(res, 404, "not_found"));

  return router;
}
