// Receiving a file: the request body (raw bytes, not JSON) is streamed to a temporary file, never
// held whole in memory, while its size is counted, its SHA-256 computed and its first bytes kept.
// Over the limit, the transfer stops at once.
import { createHash } from "node:crypto";
import { createWriteStream } from "node:fs";
import { Transform } from "node:stream";
import { pipeline } from "node:stream/promises";
import type { Request } from "express";
import { HEAD_BYTES, MAX_FILE_BYTES } from "./formats.ts";

// A refused upload: an HTTP status and an error code for the page
export class UploadError extends Error {
  readonly status: number;
  readonly code: string;
  constructor(status: number, code: string) {
    super(code);
    this.status = status;
    this.code = code;
  }
}

export type Received = { size: number; sha256: string; head: Buffer };

export async function receive(req: Request, tmpPath: string, maxBytes = MAX_FILE_BYTES): Promise<Received> {
  if (Number(req.get("content-length") ?? 0) > maxBytes) throw new UploadError(413, "file_too_large");

  const hash = createHash("sha256");
  let size = 0;
  let head = Buffer.alloc(0);
  const check = new Transform({
    transform(chunk: Buffer, _encoding, done) {
      size += chunk.length;
      if (size > maxBytes) return done(new UploadError(413, "file_too_large"));
      if (head.length < HEAD_BYTES) head = Buffer.concat([head, chunk.subarray(0, HEAD_BYTES - head.length)]);
      hash.update(chunk);
      done(null, chunk);
    },
  });
  await pipeline(req, check, createWriteStream(tmpPath));
  if (size === 0) throw new UploadError(400, "file_empty");
  return { size, sha256: hash.digest("hex"), head };
}
