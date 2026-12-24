import express, { type ErrorRequestHandler, type RequestHandler } from "express";
import { audit } from "./audit.ts";
import { readCookie } from "./cookies.ts";
import type { Db } from "./db.ts";
import type { Mailer } from "./mail.ts";
import { accountRoutes } from "./routes/account.ts";
import { adminOnly, adminRoutes } from "./routes/admin.ts";
import { auditRoutes } from "./routes/auditlog.ts";
import { authRoutes } from "./routes/auth.ts";
import { documentCategoryRoutes } from "./routes/document-categories.ts";
import { documentRoutes, type Files } from "./routes/documents.ts";
import { feedbackAdminRoutes, feedbackRoutes } from "./routes/feedback.ts";
import { fundRoutes } from "./routes/funds.ts";
import { officialDocumentRoutes } from "./routes/official-documents.ts";
import { actorOf, fail, ipOf, recordDenied } from "./routes/helpers.ts";
import { profileRoutes } from "./routes/profile.ts";
import { publicationRoutes } from "./routes/publications.ts";
import { referenceRoutes } from "./routes/reference.ts";
import { requestRoutes } from "./routes/requests.ts";
import { searchRoutes } from "./routes/search.ts";
import { setupCheckRoutes } from "./routes/setup-checks.ts";
import { streamRoutes } from "./routes/stream.ts";
import { notificationRoutes } from "./routes/notifications.ts";
import { createHub, type Hub } from "./live.ts";
import type { TrustProxy } from "./proxy.ts";
import type { SecretBox } from "./security/secretbox.ts";
import { findSessionUser, SESSION_COOKIE, type SessionUser } from "./sessions.ts";

export type AppOptions = {
  db: Db | null; // null: no database configured (developer PC)
  box: SecretBox; // encrypts the authenticator secrets
  mailer: Mailer | null; // null: e-mail sending not configured yet
  publicUrl: string; // https://<domain> on the VM, http://localhost:3000 on a PC
  files?: Files | null; // where documents are kept and how they are checked; null: uploads refused
  hub?: Hub; // the open live connections (live.ts); one per API process
  afterChange?: () => void; // a business event was just committed: the notification task runs (tasks.ts)
  // Who may give the visitor's address in X-Forwarded-For (proxy.ts): Caddy on the VM; on a PC,
  // the Next.js dev server on the same machine ("loopback")
  trustProxy?: TrustProxy | "loopback";
};

export function createApp({ db, box, mailer, publicUrl, files = null, hub = createHub(), afterChange = () => {}, trustProxy = "loopback" }: AppOptions) {
  const app = express();
  app.disable("x-powered-by");
  app.set("trust proxy", trustProxy); // req.ip: the visitor's address (rate limits, audit), whoever relays it
  app.use(express.json({ limit: "1mb" }));

  // Our pages reach the API with fetch (Sec-Fetch-Dest "empty") or by navigation ("document": a
  // download link, the sign-out form); server components send no such header. An image, frame,
  // style or script pointing at /api is never ours (HTML of a publication, a page of another
  // site): refused before the session is read, so it writes nothing in the reader's name.
  // Nor is a request from another host of the same site (Sec-Fetch-Site "same-site"): the
  // SameSite cookie goes with it, and under a shared domain (cloudapp.azure.com) that host may be
  // anyone's. Our own pages are "same-origin"; a link from an e-mail or another site, "cross-site".
  const pageDestinations = new Set(["empty", "document"]);
  const pageRequestsOnly: RequestHandler = (req, res, next) => {
    const destination = req.get("sec-fetch-dest");
    if ((destination === undefined || pageDestinations.has(destination)) && req.get("sec-fetch-site") !== "same-site") {
      next();
      return;
    }
    res.status(403).json({ error: "bad_destination" });
  };
  app.use(pageRequestsOnly);

  // Anything that changes data must come from our own pages: the browser sets Origin and
  // another site cannot fake it (protection against CSRF, with the SameSite cookie)
  const expectedOrigin = new URL(publicUrl).origin;
  const sameOrigin: RequestHandler = (req, res, next) => {
    if (["GET", "HEAD", "OPTIONS"].includes(req.method) || req.get("origin") === expectedOrigin) {
      next();
      return;
    }
    res.status(403).json({ error: "bad_origin" });
  };
  app.use(sameOrigin);

  // Who is calling: the session cookie gives the user, on every request, whoever relays it (web included)
  const currentUser: RequestHandler = async (req, res, next) => {
    const token = readCookie(req, SESSION_COOKIE);
    res.locals.user = db && token ? await findSessionUser(db, token) : null;
    next();
  };
  app.use(currentUser);

  // Auditor accounts (compliance) read everything and change nothing: the API refuses every
  // change (signing out apart), whatever the page shows, and records every page they read.
  const auditorReadOnly: RequestHandler = async (req, res, next) => {
    const user = res.locals.user as SessionUser | null;
    if (!db || !user?.isAuditor) return next();
    const reading = req.method === "GET" || req.method === "HEAD";
    if (!reading && !req.path.startsWith("/api/auth/")) {
      await recordDenied(db, req, res, { reason: "auditor_read_only" });
      return fail(res, 403, "read_only");
    }
    if (reading && req.path !== "/api/me" && req.path !== "/api/health") {
      // The address read, its filters included, but never a link's single-use token
      const url = new URL(req.originalUrl, "http://api");
      url.searchParams.delete("token");
      await audit(db, { action: "auditor.viewed", actor: actorOf(res), ip: ipOf(req), detail: { path: (url.pathname + url.search).slice(0, 200) } });
    }
    next();
  };
  app.use(auditorReadOnly);

  // Called by deploy.sh after each deployment and by the container's health check (an outside check
  // by Azure Monitor is a planned improvement): is the API up, and does it reach MySQL?
  app.get("/api/health", async (_req, res) => {
    if (!db) {
      res.json({ status: "ok", database: "not_configured" });
      return;
    }
    try {
      await db.rows("SELECT 1");
      res.json({ status: "ok", database: "ok" });
    } catch {
      res.status(503).json({ status: "error", database: "unreachable" });
    }
  });

  app.use("/api/auth", authRoutes(db, box));
  app.use("/api/account", accountRoutes({ db, box, mailer, publicUrl }));
  // Administration: platform administrators; auditors read it (their changes are refused above)
  app.use("/api/admin", adminOnly(db), adminRoutes({ db, mailer, publicUrl }));
  app.use("/api/admin", adminOnly(db), referenceRoutes({ db }));
  app.use("/api/admin", adminOnly(db), auditRoutes(db));
  app.use("/api/admin", adminOnly(db), setupCheckRoutes(db));
  app.use("/api/admin", adminOnly(db), documentCategoryRoutes(db));
  app.use("/api/admin", adminOnly(db), feedbackAdminRoutes(db));
  app.use("/api/feedback", feedbackRoutes(db));
  app.use("/api/funds", fundRoutes(db));
  app.use("/api/funds/:id", officialDocumentRoutes(db)); // its official documents and its own categories
  app.use("/api/requests", requestRoutes(db, hub, afterChange));
  app.use("/api/notifications", notificationRoutes(db, hub));
  app.use("/api/stream", streamRoutes(db, hub));
  app.use("/api/documents", documentRoutes(db, files));
  app.use("/api/publications", publicationRoutes(db, afterChange));
  app.use("/api/profile", profileRoutes(db));
  app.use("/api/search", searchRoutes(db));

  // The signed-in user, for the pages; 401 when nobody is signed in
  app.get("/api/me", (_req, res) => {
    const user = res.locals.user as SessionUser | null;
    if (!user) {
      res.status(401).json({ error: "not_signed_in" });
      return;
    }
    res.json(user);
  });

  app.use((_req, res) => {
    res.status(404).json({ error: "not_found" });
  });

  // Never send the error details to the browser: they stay in the container logs
  const onError: ErrorRequestHandler = (err, _req, res, _next) => {
    console.error(err);
    res.status(500).json({ error: "internal_error" });
  };
  app.use(onError);

  return app;
}
