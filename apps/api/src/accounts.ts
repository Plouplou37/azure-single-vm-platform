// Account rules shared by sign-in, activation, password reset and the admin command.
import type { Db } from "./db.ts";
import { newRecoveryCode, normalizeRecoveryCode, randomToken, sha256 } from "./security/random.ts";
import type { SecretBox } from "./security/secretbox.ts";
import { newTotpSecret, verifyTotp } from "./security/totp.ts";

// --- Single-use e-mail links

export type LinkPurpose = "setup" | "reset";
const LINK_HOURS: Record<LinkPurpose, number> = { setup: 72, reset: 1 };

export async function createLink(db: Db, userId: number, purpose: LinkPurpose): Promise<string> {
  // A new link cancels the previous ones of the same kind
  await db.run("UPDATE account_tokens SET used_at = UTC_TIMESTAMP() WHERE user_id = ? AND purpose = ? AND used_at IS NULL", [
    userId,
    purpose,
  ]);
  const token = randomToken();
  await db.run(
    `INSERT INTO account_tokens (id, user_id, purpose, expires_at)
     VALUES (?, ?, ?, UTC_TIMESTAMP() + INTERVAL ${LINK_HOURS[purpose]} HOUR)`,
    [sha256(token), userId, purpose],
  );
  return token;
}

export type LinkInfo = { userId: number; email: string; name: string; locked: boolean; pendingTotp: Buffer | null };

// The account behind a link, or null: unknown, already used, expired, or account deactivated
export async function findLink(db: Db, token: string, purpose: LinkPurpose): Promise<LinkInfo | null> {
  const [row] = await db.rows<{
    user_id: number;
    email: string;
    name: string;
    locked: number;
    pending_totp_secret: Buffer | null;
  }>(
    `SELECT t.user_id, u.email, u.name, t.pending_totp_secret,
            COALESCE(u.locked_until > UTC_TIMESTAMP(), 0) AS locked
       FROM account_tokens t JOIN users u ON u.id = t.user_id
      WHERE t.id = ? AND t.purpose = ? AND t.used_at IS NULL AND t.expires_at > UTC_TIMESTAMP() AND u.active`,
    [sha256(token), purpose],
  );
  if (!row) return null;
  return {
    userId: Number(row.user_id),
    email: row.email,
    name: row.name,
    locked: Boolean(row.locked),
    pendingTotp: row.pending_totp_secret,
  };
}

// The authenticator secret of an activation link: created once, then the same one is returned
// (page reloaded, two requests at once), so the QR code shown is always the one that will be checked.
export async function pendingTotpSecret(db: Db, box: SecretBox, token: string, link: LinkInfo): Promise<Buffer> {
  if (link.pendingTotp) return box.open(link.pendingTotp);
  await db.run("UPDATE account_tokens SET pending_totp_secret = ? WHERE id = ? AND pending_totp_secret IS NULL", [
    box.seal(newTotpSecret()),
    sha256(token),
  ]);
  const [row] = await db.rows<{ pending_totp_secret: Buffer }>("SELECT pending_totp_secret FROM account_tokens WHERE id = ?", [
    sha256(token),
  ]);
  if (!row?.pending_totp_secret) throw new Error("activation secret not saved");
  return box.open(row.pending_totp_secret);
}

// Marks the link used. False if it was used in the meantime (two tabs, double click).
export async function consumeLink(db: Db, token: string): Promise<boolean> {
  return (await db.run("UPDATE account_tokens SET used_at = UTC_TIMESTAMP() WHERE id = ? AND used_at IS NULL", [sha256(token)])) === 1;
}

// --- Second factor: a code from the authenticator app, or a recovery code

export async function checkSecondFactor(db: Db, box: SecretBox, userId: number, input: string): Promise<boolean> {
  const code = input.replace(/\s/g, "");

  if (/^\d{6}$/.test(code)) {
    const [user] = await db.rows<{ totp_secret: Buffer | null; totp_last_step: number | null }>(
      "SELECT totp_secret, totp_last_step FROM users WHERE id = ?",
      [userId],
    );
    if (!user?.totp_secret) return false;
    const lastStep = user.totp_last_step === null ? null : Number(user.totp_last_step);
    const step = verifyTotp(box.open(user.totp_secret), code, Date.now(), lastStep);
    if (step === null) return false;
    // Recorded only if no other request used this code first: a code works once
    return (
      (await db.run("UPDATE users SET totp_last_step = ? WHERE id = ? AND (totp_last_step IS NULL OR totp_last_step < ?)", [
        step,
        userId,
        step,
      ])) === 1
    );
  }

  const recovery = normalizeRecoveryCode(code);
  if (recovery.length !== 10) return false;
  const plain = sha256(recovery);
  return (
    (await db.run(
      `UPDATE recovery_codes SET used_at = UTC_TIMESTAMP()
        WHERE user_id = ? AND used_at IS NULL AND ((keyed AND code_hash = ?) OR (NOT keyed AND code_hash = ?))`,
      [userId, box.fingerprint(plain), plain],
    )) === 1
  );
}

// --- Recovery codes, as stored: the HMAC (box.fingerprint, keyed with MFA_ENCRYPTION_KEY) of the
// code's SHA-256. The SHA-256 alone could be found from a copy of the database by trying every
// possible code (about 2^49.5 of them, a day of a gaming graphics card); the HMAC cannot without
// the key, which no backup holds. Rows written before it (`keyed` false) hold the plain SHA-256.

// 10 new recovery codes; the previous ones stop working. Returned once, never stored in clear.
export async function replaceRecoveryCodes(db: Db, box: SecretBox, userId: number): Promise<string[]> {
  const codes = Array.from({ length: 10 }, newRecoveryCode);
  await db.run("DELETE FROM recovery_codes WHERE user_id = ?", [userId]);
  for (const code of codes) {
    await db.run("INSERT INTO recovery_codes (user_id, code_hash, keyed) VALUES (?, ?, TRUE)", [
      userId,
      box.fingerprint(sha256(normalizeRecoveryCode(code))),
    ]);
  }
  return codes;
}

// At start-up: the rows written before the HMAC get it, computed from their SHA-256, so the codes
// themselves are never needed. Each row once (AND NOT keyed). Returns the number converted. One
// way: a version older than this one no longer recognises a converted code.
export async function keyRecoveryCodes(db: Db, box: SecretBox): Promise<number> {
  const rows = await db.rows<{ user_id: number; code_hash: string }>("SELECT user_id, code_hash FROM recovery_codes WHERE NOT keyed");
  let converted = 0;
  for (const r of rows) {
    converted += await db.run("UPDATE recovery_codes SET code_hash = ?, keyed = TRUE WHERE user_id = ? AND code_hash = ? AND NOT keyed", [
      box.fingerprint(r.code_hash),
      r.user_id,
      r.code_hash,
    ]);
  }
  return converted;
}

// --- Fresh start for an account: password, authenticator, recovery codes and sessions removed,
// a new activation link returned. Lost phone and codes, expired link, or a new account.
export async function restartActivation(db: Db, publicUrl: string, userId: number): Promise<string> {
  return db.tx(async (t) => {
    await t.run(
      `UPDATE users SET password_hash = NULL, totp_secret = NULL, totp_last_step = NULL,
              failed_logins = 0, locked_until = NULL
        WHERE id = ?`,
      [userId],
    );
    await t.run("DELETE FROM recovery_codes WHERE user_id = ?", [userId]);
    await t.run("DELETE FROM sessions WHERE user_id = ?", [userId]);
    return `${publicUrl}/activation?token=${await createLink(t, userId, "setup")}`;
  });
}

// --- Wrong passwords and codes: 5 in a row lock the account for 15 minutes

// While locked, a failure is not counted and does not extend the lock; once the lock is over, the
// count starts again. Otherwise one wrong attempt every 15 minutes would keep anyone locked out.
export async function recordFailure(db: Db, userId: number): Promise<void> {
  // MySQL applies the assignments in order: on the second line, failed_logins is already the new
  // value, locked_until still the old one
  await db.run(
    `UPDATE users SET
            failed_logins = IF(locked_until > UTC_TIMESTAMP(), failed_logins, IF(locked_until IS NULL, failed_logins, 0) + 1),
            locked_until = IF(locked_until > UTC_TIMESTAMP(), locked_until,
                              IF(failed_logins >= 5, UTC_TIMESTAMP() + INTERVAL 15 MINUTE, NULL))
      WHERE id = ?`,
    [userId],
  );
}

export async function recordSignIn(db: Db, userId: number): Promise<void> {
  await db.run("UPDATE users SET failed_logins = 0, locked_until = NULL, last_login_at = UTC_TIMESTAMP() WHERE id = ?", [userId]);
}

// --- New accounts, created by a platform administrator

export const EMAIL = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;

export type NewAccount = {
  email: string;
  name: string;
  isAdmin: boolean;
  isAuditor: boolean;
  organisationId: number | null;
};

// Creates the account and its activation link, in the caller's transaction. null: the address
// already has an account.
export async function createAccount(db: Db, publicUrl: string, account: NewAccount): Promise<{ id: number; link: string } | null> {
  const [existing] = await db.rows<{ id: number }>("SELECT id FROM users WHERE email = ?", [account.email]);
  if (existing) return null;
  await db.run("INSERT INTO users (email, name, is_admin, is_auditor, organisation_id) VALUES (?, ?, ?, ?, ?)", [
    account.email,
    account.name,
    account.isAdmin,
    account.isAuditor,
    account.organisationId,
  ]);
  const [user] = await db.rows<{ id: number }>("SELECT id FROM users WHERE email = ?", [account.email]);
  if (!user) throw new Error("account not found after creation");
  const id = Number(user.id);
  return { id, link: await restartActivation(db, publicUrl, id) };
}
