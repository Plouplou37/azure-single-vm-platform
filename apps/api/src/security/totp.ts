// Authenticator app codes (TOTP, RFC 6238): the app and the server share a secret, and both
// compute a 6-digit code from it and the current 30-second step. Works with Microsoft
// Authenticator, Google Authenticator, etc. Nothing is sent: no e-mail, no SMS.
import { createHmac, randomBytes, timingSafeEqual } from "node:crypto";

const STEP_SECONDS = 30;
const DIGITS = 6;

export function newTotpSecret(): Buffer {
  return randomBytes(20); // 160 bits, the size RFC 4226 recommends
}

// The code for one 30-second step (HOTP, RFC 4226, with the step as counter)
export function totpAt(secret: Buffer, step: number, digits = DIGITS): string {
  const counter = Buffer.alloc(8);
  counter.writeBigUInt64BE(BigInt(step));
  const mac = createHmac("sha1", secret).update(counter).digest();
  const offset = mac[mac.length - 1]! & 0x0f;
  const value = mac.readUInt32BE(offset) & 0x7fffffff;
  return String(value % 10 ** digits).padStart(digits, "0");
}

// The step the code belongs to, or null. One step either side is accepted (clock drift of the
// phone), and only steps after lastStep: a code already used cannot be replayed.
export function verifyTotp(secret: Buffer, code: string, nowMs: number, lastStep: number | null): number | null {
  if (!/^\d{6}$/.test(code)) return null;
  const now = Math.floor(nowMs / 1000 / STEP_SECONDS);
  for (const step of [now - 1, now, now + 1]) {
    if (lastStep !== null && step <= lastStep) continue;
    if (timingSafeEqual(Buffer.from(totpAt(secret, step)), Buffer.from(code))) return step;
  }
  return null;
}

// Base32 (RFC 4648), the format authenticator apps expect for the secret
const BASE32 = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";
export function base32(data: Buffer): string {
  let bits = 0;
  let value = 0;
  let out = "";
  for (const byte of data) {
    value = (value << 8) | byte;
    bits += 8;
    while (bits >= 5) {
      out += BASE32.charAt((value >>> (bits - 5)) & 31);
      bits -= 5;
    }
  }
  if (bits > 0) out += BASE32.charAt((value << (5 - bits)) & 31);
  return out;
}

// What the QR code contains: the app reads the secret, the account name and the issuer from it
export function otpauthUri(secret: Buffer, account: string, issuer = "Overlook"): string {
  const label = encodeURIComponent(`${issuer}:${account}`);
  const params = new URLSearchParams({ secret: base32(secret), issuer, algorithm: "SHA1", digits: "6", period: "30" });
  return `otpauth://totp/${label}?${params}`;
}
