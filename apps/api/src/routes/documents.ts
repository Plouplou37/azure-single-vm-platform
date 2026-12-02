// Documents: upload one (before sending the message, the request or the publication that carries
// it), download one.
//
// Upload: POST /api/documents?fund=<id>&name=<file name>, body = the file's raw bytes.
//   Checks, in order: the user follows the active fund, accepted format, size (50 MB), first
//   bytes matching the format, antivirus. Only then is the file kept and recorded, unattached:
//   sending the message or request attaches it (routes/requests.ts). Infected: refused, recorded.
//   For a publication: ?for=publication instead of ?fund=, by an account allowed to publish; the
//   document has no fund, saving the draft attaches it (routes/publications.ts).
// Download: GET /api/documents/:id, for whoever sees its fund (an archived official document: the
//   managers, administrators and auditors), or its publication (its uploader
//   too, while unattached). Always as an attachment, never opened as a page of the site. Every
//   download is recorded. ?preview=1 (PDF and images): the same file, fetched by the page to draw
//   it itself, recorded as a preview.
import { Router, type Request, type Response } from "express";
import { fundAccess, fundForUser, officialDocumentRights, publicationForUser, visibleRequests } from "../access.ts";
import { audit } from "../audit.ts";
import type { Db } from "../db.ts";
import { attachmentHeader, cleanFileName, formatOf } from "../files/formats.ts";
import type { Scanner } from "../files/scanner.ts";
import type { Storage } from "../files/storage.ts";
import { receive, UploadError } from "../files/upload.ts";
import { actorOf, fail, idOf, ipOf, limit, recordDenied, signedIn, unavailable, userOf } from "./helpers.ts";

export type Files = { storage: Storage; scanner: Scanner };

// The types the pages may draw as a preview (never Word, Excel, PowerPoint or CSV)
const PREVIEWABLE = ["application/pdf", "image/png", "image/jpeg"];

export function documentRoutes(db: Db | null, files: Files | null): Router {
  const router = Router();
  router.use(signedIn);

  const trace = (t: Db, req: Request, res: Response, action: string, documentId: number | null, fundId: number | null, detail: Record<string, unknown>, outcome?: "blocked") =>
    audit(t, { action, outcome, actor: actorOf(res), ip: ipOf(req), object: documentId ? { type: "document", id: documentId } : undefined, fundId, detail });

  // 60 files per quarter of an hour and per address: enough for a batch, not for flooding the antivirus
  router.post("/", limit(60), async (req, res) => {
    if (!db) return unavailable(res);
    if (!files) return fail(res, 503, "files_unavailable");
    const user = userOf(res)!;
    const forPublication = req.query.for === "publication";
    const fundId = forPublication ? null : idOf(req.query.fund);
    const name = cleanFileName(req.query.name);
    if (!forPublication && fundId === null) return fail(res, 400, "invalid_fund");
    if (!name) return fail(res, 400, "invalid_file_name");
    const format = formatOf(name);
    if (!format) return fail(res, 400, "file_type_not_allowed");

    if (forPublication) {
      // A publication's document: only the accounts an administrator allowed to publish
      if (!user.canPublish) {
        await recordDenied(db, req, res, { reason: "publisher_only" });
        return fail(res, 403, "publish_not_allowed");
      }
    } else {
      // Writing on a fund: following it (administrators and auditors follow none: they do not upload)
      const { fund, exists } = await fundAccess(db, user, fundId!);
      if (!fund || !fund.active || fund.level !== "contributor") {
        if (!fund && exists) await recordDenied(db, req, res, { object: { type: "fund", id: fundId! }, fundId, reason: "not_a_member" });
        return fail(res, 400, "invalid_fund");
      }
    }

    const tmp = files.storage.tmpPath();
    try {
      const received = await receive(req, tmp);
      if (!format.looksRight(received.head)) return fail(res, 400, "file_content_mismatch");

      let verdict;
      try {
        verdict = await files.scanner.scan(tmp);
      } catch (err) {
        console.error("Antivirus unavailable:", err instanceof Error ? err.message : err);
        return fail(res, 503, "scan_unavailable"); // not checked = not kept
      }
      const detail = { name, size: received.size, sha256: received.sha256 };
      if (!verdict.clean) {
        await trace(db, req, res, "document.blocked", null, fundId, { ...detail, signature: verdict.signature }, "blocked");
        // Beyond clamd's limits (AlertExceedsMax, docker-compose.yml): not a virus found, a file
        // that could not be scanned to the end, and so is not kept either
        if (verdict.signature.startsWith("Heuristics.Limits.Exceeded")) return fail(res, 422, "file_not_scannable");
        return fail(res, 422, "file_infected");
      }

      const key = await files.storage.keep(tmp);
      const id = await db.tx(async (t) => {
        await t.run(
          "INSERT INTO documents (fund_id, name, content_type, size, sha256, storage_key, uploaded_by) VALUES (?, ?, ?, ?, ?, ?, ?)",
          [fundId, name, format.mime, received.size, received.sha256, key, user.id],
        );
        const [row] = await t.rows<{ id: number }>("SELECT LAST_INSERT_ID() AS id");
        const documentId = Number(row!.id);
        await trace(t, req, res, "document.uploaded", documentId, fundId, forPublication ? { ...detail, for: "publication" } : detail);
        return documentId;
      });
      res.status(201).json({ id, name, size: received.size, contentType: format.mime });
    } catch (err) {
      if (err instanceof UploadError) return fail(res, err.status, err.code);
      throw err;
    } finally {
      await files.storage.discard(tmp); // nothing left behind (already moved when kept)
    }
  });

  router.get("/:id", async (req, res) => {
    if (!db) return unavailable(res);
    if (!files) return fail(res, 503, "files_unavailable");
    const user = userOf(res)!;
    const id = idOf(req.params.id);
    const [doc] = id
      ? await db.rows<{
          fund_id: number | null;
          request_id: number | null;
          uploaded_by: number;
          name: string;
          content_type: string;
          size: number;
          sha256: string;
          storage_key: string;
          publication_id?: number | null;
        }>("SELECT fund_id, request_id, uploaded_by, name, content_type, size, sha256, storage_key, publication_id FROM documents WHERE id = ?", [id])
      : [];
    if (!doc) return fail(res, 404, "not_found");
    const fundId = doc.fund_id == null ? null : Number(doc.fund_id);
    // Same rule as the rest: a publication's document for whoever sees the publication, a fund's
    // document for whoever sees the fund; an official document no longer in force for those who
    // see the archives (access.ts officialDocumentRights); an unattached upload is its uploader's only
    const uploader = Number(doc.uploaded_by) === user.id;
    let visible: boolean;
    if (doc.publication_id != null) visible = await publicationForUser(db, user, Number(doc.publication_id));
    else if (fundId === null) visible = uploader;
    else {
      const [official] = await db.rows<{ archived_at: unknown }>("SELECT archived_at FROM official_documents WHERE document_id = ?", [id]);
      if (official) {
        const rights = await officialDocumentRights(db, user, fundId);
        visible = rights.fund !== null && (official.archived_at == null || rights.seesArchived);
      } else if (doc.request_id !== null) {
        // A conseil's attachment: for whoever sees the conseil (one of its funds)
        const requests = visibleRequests(user, "r");
        const rows = await db.rows("SELECT r.id FROM requests r WHERE r.id = ? AND " + requests.sql, [Number(doc.request_id), ...requests.params]);
        visible = rows.length === 1;
      } else {
        visible = uploader && (await fundForUser(db, user, fundId)) !== null;
      }
    }
    if (!visible) {
      const reason = doc.publication_id != null ? "not_a_reader" : "not_a_member";
      await recordDenied(db, req, res, { object: { type: "document", id: id! }, fundId, reason });
      return fail(res, 404, "not_found");
    }
    // ?preview=1: the page draws the file itself (PDF through PDF.js, images), for PDF and images
    // only. Same bytes, same headers (still an attachment if opened directly), its own audit action.
    const preview = req.query.preview === "1";
    if (preview && !PREVIEWABLE.includes(doc.content_type)) return fail(res, 400, "preview_not_available");

    const stream = files.storage.read(doc.storage_key);
    // The visitor gone (closed tab, cancelled download), before the file opened or while it flows:
    // the storage read stops too (pipe never stops it), and with it the download from Azure. After
    // a full download, destroying the finished stream does nothing.
    res.once("close", () => stream.destroy());
    stream.once("open", async () => {
      if (res.destroyed) return; // gone while the storage answered: nothing sent, nothing recorded
      try {
        await trace(db, req, res, preview ? "document.previewed" : "document.downloaded", id, fundId, { name: doc.name, sha256: doc.sha256 });
      } catch (err) {
        // No download without its trace
        console.error(`Document ${id}: download not recorded:`, err instanceof Error ? err.message : err);
        stream.destroy();
        return fail(res, 500, "internal_error");
      }
      res.setHeader("content-type", doc.content_type);
      res.setHeader("content-length", String(doc.size));
      res.setHeader("content-disposition", attachmentHeader(doc.name));
      res.setHeader("x-content-type-options", "nosniff");
      res.setHeader("cache-control", "private, no-store");
      stream.pipe(res);
    });
    stream.once("error", (err: NodeJS.ErrnoException) => {
      // Missing from the storage (on a developer PC: uploaded from another PC sharing the database)
      const missing = err.code === "ENOENT";
      console.error(`Document ${id}: file ${missing ? "missing" : "unreadable"}:`, err.message);
      if (!res.headersSent) fail(res, missing ? 404 : 500, missing ? "file_missing" : "internal_error");
      else res.destroy();
    });
  });

  return router;
}
