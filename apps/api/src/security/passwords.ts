// Passwords are never stored: only a scrypt hash (Node's crypto, no extra library).
// Parameters from the OWASP Password Storage Cheat Sheet: N=2^17, r=8, p=1, i.e. about 128 MB
// and ~0.2 s per attempt, which makes guessing from a stolen database very slow.
import { randomBytes, scrypt, timingSafeEqual, type ScryptOptions } from "node:crypto";

const N = 2 ** 17;
const R = 8;
const P = 1;
const KEY_LENGTH = 32;

function derive(password: string, salt: Buffer, options: ScryptOptions): Promise<Buffer> {
  const maxmem = 256 * 1024 * 1024; // above 128 * N * r, otherwise Node refuses
  return new Promise((resolve, reject) =>
    scrypt(password.normalize("NFC"), salt, KEY_LENGTH, { ...options, maxmem }, (err, key) =>
      err ? reject(err) : resolve(key),
    ),
  );
}

// Stored as: scrypt$N$r$p$salt$hash (base64). The parameters travel with the hash,
// so they can be raised later without breaking existing passwords.
export async function hashPassword(password: string): Promise<string> {
  const salt = randomBytes(16);
  const key = await derive(password, salt, { N, r: R, p: P });
  return ["scrypt", N, R, P, salt.toString("base64"), key.toString("base64")].join("$");
}

export async function verifyPassword(password: string, stored: string): Promise<boolean> {
  const [scheme, n, r, p, salt, hash] = stored.split("$");
  if (scheme !== "scrypt" || !salt || !hash) return false;
  const expected = Buffer.from(hash, "base64");
  const key = await derive(password, Buffer.from(salt, "base64"), { N: Number(n), r: Number(r), p: Number(p) });
  return key.length === expected.length && timingSafeEqual(key, expected);
}

// When the e-mail is unknown, a password is still checked against this hash:
// the answer takes the same time, so response times do not reveal which addresses exist
let dummy: Promise<string> | undefined;
export function dummyHash(): Promise<string> {
  dummy ??= hashPassword(randomBytes(16).toString("hex"));
  return dummy;
}

// Length is what matters (NIST SP 800-63B): no forced mix of symbols, no expiry
export function passwordProblem(password: string, email: string): string | null {
  if (password.length < 12) return "password_too_short";
  if (password.length > 128) return "password_too_long";
  const name = email.split("@")[0]?.toLowerCase() ?? "";
  if (name.length >= 3 && password.toLowerCase().includes(name)) return "password_contains_email";
  return null;
}
