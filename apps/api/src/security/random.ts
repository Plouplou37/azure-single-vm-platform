import { createHash, randomBytes, randomInt } from "node:crypto";

// Session cookies and e-mail links: 256 random bits. Only their SHA-256 goes into the database.
export const randomToken = () => randomBytes(32).toString("base64url");
export const sha256 = (value: string) => createHash("sha256").update(value).digest("hex");

// Recovery codes: 10 characters without look-alikes (no i, l, o, 0, 1), shown as "abcde-fghjk"
const ALPHABET = "abcdefghjkmnpqrstuvwxyz23456789";
export function newRecoveryCode(): string {
  let code = "";
  for (let i = 0; i < 10; i++) code += ALPHABET.charAt(randomInt(ALPHABET.length));
  return `${code.slice(0, 5)}-${code.slice(5)}`;
}

// What the user types may contain spaces, dashes or capitals
export const normalizeRecoveryCode = (code: string) => code.toLowerCase().replace(/[^a-z0-9]/g, "");
