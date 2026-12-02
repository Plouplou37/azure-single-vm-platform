import { test } from "node:test";
import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { checkSecondFactor, keyRecoveryCodes } from "../accounts.ts";
import type { Db } from "../db.ts";
import { hashPassword, passwordProblem, verifyPassword } from "./passwords.ts";
import { normalizeRecoveryCode, newRecoveryCode, sha256 } from "./random.ts";
import { createSecretBox } from "./secretbox.ts";
import { base32, otpauthUri, totpAt, verifyTotp } from "./totp.ts";

// --- Passwords

test("a password matches its own hash only", async () => {
  const stored = await hashPassword("correct horse battery");
  assert.match(stored, /^scrypt\$131072\$8\$1\$/);
  assert.equal(await verifyPassword("correct horse battery", stored), true);
  assert.equal(await verifyPassword("correct horse batterY", stored), false);
});

test("two hashes of the same password differ (random salt)", async () => {
  assert.notEqual(await hashPassword("same password here"), await hashPassword("same password here"));
});

test("a malformed stored value never matches", async () => {
  assert.equal(await verifyPassword("anything", "not-a-hash"), false);
});

test("password rules: 12 characters minimum, not the e-mail", () => {
  assert.equal(passwordProblem("short", "anne@cgp.fr"), "password_too_short");
  assert.equal(passwordProblem("anne.dupont-2025", "anne.dupont@cgp.fr"), "password_contains_email");
  assert.equal(passwordProblem("a long enough passphrase", "anne@cgp.fr"), null);
});

// --- Authenticator codes: test vectors of RFC 6238 (SHA-1), last 6 digits

const rfcSecret = Buffer.from("12345678901234567890");

test("TOTP matches RFC 6238", () => {
  assert.equal(totpAt(rfcSecret, Math.floor(59 / 30), 8), "94287082");
  assert.equal(totpAt(rfcSecret, Math.floor(1111111109 / 30)), "081804");
  assert.equal(totpAt(rfcSecret, Math.floor(1234567890 / 30)), "005924");
});

test("TOTP accepts the current step and one either side, nothing further", () => {
  const now = 1234567890 * 1000;
  const step = Math.floor(1234567890 / 30);
  assert.equal(verifyTotp(rfcSecret, totpAt(rfcSecret, step), now, null), step);
  assert.equal(verifyTotp(rfcSecret, totpAt(rfcSecret, step - 1), now, null), step - 1);
  assert.equal(verifyTotp(rfcSecret, totpAt(rfcSecret, step + 1), now, null), step + 1);
  assert.equal(verifyTotp(rfcSecret, totpAt(rfcSecret, step - 2), now, null), null);
});

test("a TOTP code already used is refused", () => {
  const now = 1234567890 * 1000;
  const step = Math.floor(1234567890 / 30);
  assert.equal(verifyTotp(rfcSecret, totpAt(rfcSecret, step), now, step), null);
});

test("base32 and the QR code content", () => {
  assert.equal(base32(Buffer.from("foobar")), "MZXW6YTBOI"); // RFC 4648 test vector
  const uri = otpauthUri(rfcSecret, "anne@cgp.fr");
  assert.match(uri, /^otpauth:\/\/totp\/Overlook%3Aanne%40cgp\.fr\?secret=GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ&issuer=Overlook/);
});

// --- Encryption of the authenticator secrets

test("a sealed secret opens with the same key only", () => {
  const key = randomBytes(32).toString("hex");
  const box = createSecretBox(key);
  const sealed = box.seal(rfcSecret);
  assert.deepEqual(box.open(sealed), rfcSecret);
  assert.throws(() => createSecretBox(randomBytes(32).toString("hex")).open(sealed));
});

test("an altered sealed secret is refused", () => {
  const box = createSecretBox(randomBytes(32).toString("hex"));
  const sealed = box.seal(rfcSecret);
  sealed[sealed.length - 1]! ^= 1;
  assert.throws(() => box.open(sealed));
});

test("the key must be 32 bytes", () => {
  assert.throws(() => createSecretBox("abcd"));
});

test("a sealed value with a truncated tag is refused", () => {
  const box = createSecretBox(randomBytes(32).toString("hex"));
  const sealed = box.seal(Buffer.from("secret"));
  assert.throws(() => box.open(sealed.subarray(0, 20))); // nonce and 8 bytes of tag only
});

// --- Recovery codes

test("recovery codes: readable format, typed with or without dash or capitals", () => {
  const code = newRecoveryCode();
  assert.match(code, /^[a-z2-9]{5}-[a-z2-9]{5}$/);
  assert.equal(normalizeRecoveryCode(` ${code.toUpperCase()} `), code.replace("-", ""));
});

test("a fingerprint depends on the key: without it, the stored value cannot be found by trying codes", () => {
  const key = randomBytes(32).toString("hex");
  const plain = sha256("abcde23456");
  const stored = createSecretBox(key).fingerprint(plain);
  assert.match(stored, /^[0-9a-f]{64}$/);
  assert.equal(createSecretBox(key).fingerprint(plain), stored); // the same code, the same key: found again
  assert.notEqual(createSecretBox(randomBytes(32).toString("hex")).fingerprint(plain), stored);
  assert.notEqual(stored, plain);
});

// A fake database for the recovery codes: rows of { user_id, code_hash, keyed, used_at }
const codesDb = (rows: { user_id: number; code_hash: string; keyed: boolean; used_at: Date | null }[]): Db => {
  const db: Db = {
    rows: async <T>(sql: string) => (sql.includes("WHERE NOT keyed") ? rows.filter((r) => !r.keyed) : []) as T[],
    run: async (sql: string, params: unknown[] = []) => {
      if (sql.startsWith("UPDATE recovery_codes SET code_hash")) {
        const [hash, userId, old] = params;
        const row = rows.find((r) => r.user_id === userId && r.code_hash === old && !r.keyed);
        if (!row) return 0;
        Object.assign(row, { code_hash: hash, keyed: true });
        return 1;
      }
      if (sql.startsWith("UPDATE recovery_codes SET used_at")) {
        const [userId, keyedHash, plainHash] = params;
        const row = rows.find((r) => r.user_id === userId && !r.used_at && (r.keyed ? r.code_hash === keyedHash : r.code_hash === plainHash));
        if (!row) return 0;
        row.used_at = new Date();
        return 1;
      }
      return 0;
    },
    tx: (work) => work(db),
  };
  return db;
};

test("recovery codes written before the HMAC are converted once, and still work", async () => {
  const box = createSecretBox(randomBytes(32).toString("hex"));
  const code = newRecoveryCode();
  const rows = [{ user_id: 7, code_hash: sha256(normalizeRecoveryCode(code)), keyed: false, used_at: null }];
  const db = codesDb(rows);
  assert.equal(await keyRecoveryCodes(db, box), 1);
  assert.equal(await keyRecoveryCodes(db, box), 0); // already done
  assert.equal(rows[0]!.code_hash, box.fingerprint(sha256(normalizeRecoveryCode(code))));
  assert.equal(await checkSecondFactor(db, box, 7, code.toUpperCase()), true);
  assert.equal(await checkSecondFactor(db, box, 7, code), false); // once only
});

test("a recovery code not yet converted is still accepted", async () => {
  const box = createSecretBox(randomBytes(32).toString("hex"));
  const code = newRecoveryCode();
  const db = codesDb([{ user_id: 7, code_hash: sha256(normalizeRecoveryCode(code)), keyed: false, used_at: null }]);
  assert.equal(await checkSecondFactor(db, box, 7, code), true);
});
