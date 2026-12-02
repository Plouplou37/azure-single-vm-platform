// Antivirus check before a file is kept.
// - ClamAV (the clamav container) when CLAMAV_HOST is set: the file is streamed to clamd
//   (INSTREAM command). clamd's StreamMaxLength must be at least the 50 MB file limit.
// - Always: the EICAR test signature, so that the blocking path can be tried anywhere, dev included.
// Without ClamAV the production API refuses every upload (index.ts): no file goes unchecked.
import { createReadStream } from "node:fs";
import { connect } from "node:net";

export type Verdict = { clean: true } | { clean: false; signature: string };
export type Scanner = { name: string; scan(path: string): Promise<Verdict> };

const EICAR = Buffer.from("EICAR-STANDARD-ANTIVIRUS-TEST-FILE");

// Looks for the EICAR string, chunk by chunk, with an overlap: it may straddle two chunks
export async function hasEicar(path: string): Promise<boolean> {
  let tail = Buffer.alloc(0);
  for await (const chunk of createReadStream(path, { highWaterMark: 1024 * 1024 })) {
    const window = Buffer.concat([tail, chunk as Buffer]);
    if (window.includes(EICAR)) return true;
    tail = window.subarray(Math.max(0, window.length - EICAR.length));
  }
  return false;
}

// Developer PC: no ClamAV, only the test signature
export const eicarOnlyScanner: Scanner = {
  name: "eicar-test-only",
  async scan(path) {
    return (await hasEicar(path)) ? { clean: false, signature: "Eicar-Test-Signature" } : { clean: true };
  },
};

// clamd's answer: "stream: OK", "stream: <signature> FOUND", or an error (size limit, engine…)
export function readVerdict(reply: string): Verdict {
  if (/:\s*OK\s*$/.test(reply)) return { clean: true };
  const found = /:\s*(.+?)\s+FOUND\s*$/.exec(reply);
  if (found) return { clean: false, signature: found[1] ?? "unknown" };
  throw new Error(`clamd: ${reply}`); // the upload is then refused: a file not checked is not kept
}

export function clamavScanner(host: string, port: number): Scanner {
  return {
    name: "clamav",
    async scan(path) {
      if (await hasEicar(path)) return { clean: false, signature: "Eicar-Test-Signature" };
      return readVerdict(await instream(host, port, path));
    },
  };
}

function instream(host: string, port: number, path: string): Promise<string> {
  return new Promise((resolve, reject) => {
    const socket = connect({ host, port });
    const answer: Buffer[] = [];
    socket.setTimeout(120_000, () => socket.destroy(new Error("clamd timeout")));
    socket.on("data", (d) => answer.push(d));
    socket.on("error", reject);
    socket.on("close", () => resolve(Buffer.concat(answer).toString("utf8").replace(/\0/g, "").trim()));
    socket.on("connect", async () => {
      try {
        socket.write("zINSTREAM\0");
        for await (const chunk of createReadStream(path, { highWaterMark: 64 * 1024 })) {
          const data = chunk as Buffer;
          const size = Buffer.alloc(4);
          size.writeUInt32BE(data.length);
          if (!socket.write(Buffer.concat([size, data]))) await new Promise((r) => socket.once("drain", r));
        }
        socket.write(Buffer.alloc(4)); // a zero length ends the stream
      } catch (err) {
        socket.destroy(err as Error);
      }
    });
  });
}
