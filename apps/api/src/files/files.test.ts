import { test } from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { Readable } from "node:stream";
import type { Db } from "../db.ts";
import { purgeUnsentUploads } from "../tasks.ts";
import { attachmentHeader, cleanFileName, formatOf } from "./formats.ts";
import { hasEicar, readVerdict } from "./scanner.ts";
import { createBlobStorage, createStorage, type Storage } from "./storage.ts";

const EICAR = "X5O!P%@AP[4\\PZX54(P^)7CC)7}$EICAR-STANDARD-ANTIVIRUS-TEST-FILE!$H+H*";

test("formats: only the accepted extensions, whatever their case", () => {
  for (const name of ["a.pdf", "B.DOCX", "c.xlsx", "d.pptx", "e.csv", "f.jpg", "g.JPEG", "h.png"]) assert.ok(formatOf(name), name);
  for (const name of ["a.exe", "b.docm", "c.xls", "d.html", "e.svg", "f", "g.pdf.exe", "h.zip"]) assert.equal(formatOf(name), null, name);
});

test("formats: the first bytes must match the extension", () => {
  assert.ok(formatOf("a.pdf")!.looksRight(Buffer.from("%PDF-1.7\n")));
  assert.ok(!formatOf("a.pdf")!.looksRight(Buffer.from("MZ\x90\x00 an executable")));
  assert.ok(formatOf("a.xlsx")!.looksRight(Buffer.from([0x50, 0x4b, 0x03, 0x04, 0x14])));
  assert.ok(!formatOf("a.docx")!.looksRight(Buffer.from("%PDF-")));
  assert.ok(formatOf("a.png")!.looksRight(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0])));
  assert.ok(formatOf("a.csv")!.looksRight(Buffer.from("isin;montant\nFR0010315770;1000\n")));
  assert.ok(!formatOf("a.csv")!.looksRight(Buffer.from([0x4d, 0x5a, 0x00, 0x00]))); // binary renamed .csv
});

test("file names: no folder, no control or reserved character, extension kept when shortened", () => {
  assert.equal(cleanFileName("C:\\Users\\x\\Rapport T3.pdf"), "Rapport T3.pdf");
  assert.equal(cleanFileName("../../etc/passwd"), "passwd");
  assert.equal(cleanFileName('a\u0000b<c>"d".pdf'), "a_b_c__d_.pdf");
  assert.equal(cleanFileName(".."), null);
  assert.equal(cleanFileName(""), null);
  assert.equal(cleanFileName(42), null);
  const long = cleanFileName(`${"x".repeat(300)}.xlsx`)!;
  assert.equal(long.length, 200);
  assert.ok(long.endsWith(".xlsx"));
});

test("downloads: always an attachment, the name in ASCII and in full", () => {
  assert.equal(
    attachmentHeader('Lettre "été" 2026.pdf'),
    `attachment; filename="Lettre _ete_ 2026.pdf"; filename*=UTF-8''Lettre%20%22%C3%A9t%C3%A9%22%202026.pdf`,
  );
});

test("ClamAV answers: clean, infected, or an error that refuses the file", () => {
  assert.deepEqual(readVerdict("stream: OK"), { clean: true });
  assert.deepEqual(readVerdict("stream: Win.Test.EICAR_HDB-1 FOUND"), { clean: false, signature: "Win.Test.EICAR_HDB-1" });
  assert.throws(() => readVerdict("INSTREAM size limit exceeded. ERROR"));
});

test("storage and EICAR: a file kept under a random name, the test signature found even across chunks", async () => {
  const dir = await mkdtemp(join(tmpdir(), "overlook-files-"));
  try {
    const storage = await createStorage(dir);
    const tmp = storage.tmpPath();
    await writeFile(tmp, `${"a".repeat(1024 * 1024 - 10)}${EICAR}`); // straddles the first 1 MB chunk
    assert.equal(await hasEicar(tmp), true);
    const key = await storage.keep(tmp);
    assert.match(key, /^[0-9a-f]{64}$/);
    assert.equal((await readFile(join(dir, key.slice(0, 2), key))).length, 1024 * 1024 - 10 + EICAR.length);
    assert.throws(() => storage.read("../../etc/passwd"));
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

// A stand-in for Azure: the metadata service's token, then the blob container in a Map
function fakeAzure() {
  const blobs = new Map<string, Buffer>();
  const calls: { method: string; url: string; headers: Record<string, string> }[] = [];
  let tokens = 0;
  const fetch = (async (input: string | URL | Request, init: RequestInit = {}) => {
    const url = String(input);
    const method = init.method ?? "GET";
    const headers = (init.headers ?? {}) as Record<string, string>;
    calls.push({ method, url, headers });
    if (url.startsWith("http://169.254.169.254/")) {
      tokens++;
      return Response.json({ access_token: `token-${tokens}`, expires_on: String(Math.floor(Date.now() / 1000) + 3600) });
    }
    const name = new URL(url).pathname;
    if (method === "PUT") {
      if (blobs.has(name)) return new Response(null, { status: 409 });
      blobs.set(name, Buffer.from(init.body as Uint8Array));
      return new Response(null, { status: 201 });
    }
    if (method === "DELETE") return new Response(null, { status: blobs.delete(name) ? 202 : 404 });
    const blob = blobs.get(name);
    return blob ? new Response(new Uint8Array(blob), { status: 200 }) : new Response(null, { status: 404 });
  }) as typeof globalThis.fetch;
  return { fetch, blobs, calls, tokens: () => tokens };
}

async function readAll(stream: Readable) {
  let opened = false;
  stream.once("open", () => (opened = true));
  const chunks: Buffer[] = [];
  for await (const chunk of stream) chunks.push(Buffer.from(chunk as Buffer));
  return { opened, bytes: Buffer.concat(chunks) };
}

test("blob storage: kept under the random key's place, with the VM's token and the MD5, read back, removed", async () => {
  const dir = await mkdtemp(join(tmpdir(), "overlook-blob-"));
  try {
    const azure = fakeAzure();
    const storage = await createBlobStorage({ account: "stexample", container: "documents", tmpDir: dir, fetch: azure.fetch });
    const tmp = storage.tmpPath();
    await writeFile(tmp, "%PDF-1.7 rapport");
    const key = await storage.keep(tmp);
    assert.match(key, /^[0-9a-f]{64}$/);
    const put = azure.calls.find((c) => c.method === "PUT")!;
    assert.equal(put.url, `https://stexample.blob.core.windows.net/documents/${key.slice(0, 2)}/${key}`);
    assert.equal(put.headers.authorization, "Bearer token-1");
    assert.equal(put.headers["x-ms-blob-type"], "BlockBlob");
    assert.equal(put.headers["if-none-match"], "*");
    assert.equal(put.headers["content-md5"], createHash("md5").update("%PDF-1.7 rapport").digest("base64"));
    await assert.rejects(readFile(tmp)); // the local copy is gone once stored

    const { opened, bytes } = await readAll(storage.read(key));
    assert.equal(opened, true);
    assert.equal(bytes.toString(), "%PDF-1.7 rapport");
    assert.equal(azure.tokens(), 1); // one token, kept between requests

    await storage.remove(key);
    await storage.remove(key); // already gone: not an error
    assert.equal(azure.blobs.size, 0);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test("blob storage: a missing file is an ENOENT error, an invalid key or account is refused before any request", async () => {
  const dir = await mkdtemp(join(tmpdir(), "overlook-blob-"));
  try {
    const azure = fakeAzure();
    const storage = await createBlobStorage({ account: "stexample", container: "documents", tmpDir: dir, fetch: azure.fetch });
    const error = await new Promise<NodeJS.ErrnoException>((resolve) => storage.read("ab".repeat(32)).once("error", resolve));
    assert.equal(error.code, "ENOENT");
    assert.throws(() => storage.read("../../etc/passwd"));
    await assert.rejects(createBlobStorage({ account: "evil.example.com/x", container: "documents", tmpDir: dir, fetch: azure.fetch }));
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test("the purge of uploads never sent keeps the file of one attached meanwhile", async () => {
  const removed: string[] = [];
  const storage = { remove: async (key: string) => void removed.push(key) } as unknown as Storage;
  const listed = [
    { id: 1, fund_id: null, name: "a.pdf", storage_key: "a".repeat(64) },
    { id: 2, fund_id: 5, name: "b.pdf", storage_key: "b".repeat(64) },
  ];
  const db: Db = {
    rows: async <T>() => listed as T[],
    // Document 1 was attached between the list and its DELETE: nothing deleted, its file stays
    run: async (sql: string, params: unknown[] = []) => (sql.startsWith("DELETE FROM documents") && params[0] === 1 ? 0 : 1),
    tx: (work) => work(db),
  };
  assert.equal(await purgeUnsentUploads(db, storage), 1);
  assert.deepEqual(removed, ["b".repeat(64)]);
});
