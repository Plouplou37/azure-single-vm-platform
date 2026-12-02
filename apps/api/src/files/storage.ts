// Where the files live, behind one interface: the only module that touches them.
//   - Azure Blob Storage (createBlobStorage), in production: the container `documents` of the files
//     storage account (infra/files.tf), signed in with the VM's Azure identity, whose token comes
//     from Azure's metadata service (the api container alone reaches it, ansible/roles/platform/files/imds-guard.sh).
//   - A folder (createStorage): a developer PC (FILES_DIR), the tests, and the VM before the move.
// In both, an upload waits in a local folder (tmp) while it is checked, and is kept only then.
// Keys are random, never the user's file name; stored as <first 2 characters>/<key>.
import { createHash, randomBytes } from "node:crypto";
import { createReadStream } from "node:fs";
import { mkdir, readFile, rename, rm } from "node:fs/promises";
import { join } from "node:path";
import { PassThrough, Readable } from "node:stream";
import { pipeline } from "node:stream/promises";
import type { ReadableStream as WebReadableStream } from "node:stream/web";

export type Storage = {
  tmpPath(): string; // where an upload is written while it is checked
  keep(tmpPath: string): Promise<string>; // stores a checked upload; returns its storage key
  discard(tmpPath: string): Promise<void>;
  // The file's bytes. Emits "open" once the file is found; an error with code ENOENT if it is not
  read(key: string): Readable;
  remove(key: string): Promise<void>; // only for uploads never sent (purged after a day)
};

const KEY = /^[0-9a-f]{64}$/;

// The key's place: never a path from outside
function placeOf(key: string): string {
  if (!KEY.test(key)) throw new Error("invalid storage key");
  return `${key.slice(0, 2)}/${key}`;
}

const newKey = () => randomBytes(32).toString("hex");

export async function createStorage(dir: string): Promise<Storage> {
  const tmpDir = join(dir, "tmp");
  await mkdir(tmpDir, { recursive: true });
  const pathOf = (key: string) => join(dir, placeOf(key));

  return {
    tmpPath: () => join(tmpDir, randomBytes(16).toString("hex")),
    async keep(tmpPath) {
      const key = newKey();
      await mkdir(join(dir, key.slice(0, 2)), { recursive: true });
      await rename(tmpPath, pathOf(key));
      return key;
    },
    async discard(tmpPath) {
      await rm(tmpPath, { force: true });
    },
    read: (key) => createReadStream(pathOf(key)),
    async remove(key) {
      await rm(pathOf(key), { force: true });
    },
  };
}

// A token for Azure Storage, for the VM's identity (its only one: no need to name it)
const TOKEN_URL = "http://169.254.169.254/metadata/identity/oauth2/token?api-version=2018-02-01&resource=https%3A%2F%2Fstorage.azure.com%2F";
const ACCOUNT = /^[a-z0-9]{3,24}$/;

type BlobOptions = {
  account: string; // the storage account's name (FILES_STORAGE_ACCOUNT)
  container: string;
  tmpDir: string; // local folder for the uploads being checked
  fetch?: typeof fetch; // the tests' stand-in for Azure
};

export async function createBlobStorage({ account, container, tmpDir, fetch: send = fetch }: BlobOptions): Promise<Storage> {
  if (!ACCOUNT.test(account)) throw new Error("invalid storage account name");
  await mkdir(tmpDir, { recursive: true });
  const urlOf = (key: string) => `https://${account}.blob.core.windows.net/${container}/${placeOf(key)}`;

  // Tokens last about a day: one is kept until 5 minutes before it expires
  let token: { value: string; until: number } | null = null;
  async function headers(more: Record<string, string> = {}): Promise<Record<string, string>> {
    if (!token || Date.now() >= token.until) {
      const r = await send(TOKEN_URL, { headers: { Metadata: "true" }, signal: AbortSignal.timeout(10_000) });
      if (!r.ok) throw new Error(`Azure metadata service: HTTP ${r.status}`);
      const body = (await r.json()) as { access_token: string; expires_on: string };
      token = { value: body.access_token, until: Number(body.expires_on) * 1000 - 5 * 60_000 };
    }
    return { authorization: `Bearer ${token.value}`, "x-ms-version": "2023-11-03", ...more };
  }

  return {
    tmpPath: () => join(tmpDir, randomBytes(16).toString("hex")),
    async keep(tmpPath) {
      const key = newKey();
      const body = await readFile(tmpPath); // 50 MB at most (formats.ts)
      const r = await send(urlOf(key), {
        method: "PUT",
        body,
        // Azure checks the MD5 on arrival; If-None-Match: never over an existing file
        headers: await headers({ "x-ms-blob-type": "BlockBlob", "content-md5": createHash("md5").update(body).digest("base64"), "if-none-match": "*" }),
      });
      if (!r.ok) throw new Error(`Azure Blob Storage: HTTP ${r.status} while storing a file`);
      await rm(tmpPath, { force: true });
      return key;
    },
    async discard(tmpPath) {
      await rm(tmpPath, { force: true });
    },
    read(key) {
      const url = urlOf(key); // an invalid key throws here, before any request
      const out = new PassThrough();
      const abort = new AbortController();
      out.once("close", () => abort.abort()); // the visitor left: the download from Azure stops too
      (async () => {
        const r = await send(url, { headers: await headers(), signal: abort.signal });
        if (r.status === 404) throw Object.assign(new Error("file not found in Azure Blob Storage"), { code: "ENOENT" });
        if (!r.ok || !r.body) throw new Error(`Azure Blob Storage: HTTP ${r.status} while reading a file`);
        out.emit("open");
        await pipeline(Readable.fromWeb(r.body as WebReadableStream), out);
      })().catch((err: unknown) => {
        if (!out.destroyed) out.destroy(err instanceof Error ? err : new Error(String(err)));
      });
      return out;
    },
    async remove(key) {
      const r = await send(urlOf(key), { method: "DELETE", headers: await headers() });
      if (!r.ok && r.status !== 404) throw new Error(`Azure Blob Storage: HTTP ${r.status} while removing a file`);
    },
  };
}
