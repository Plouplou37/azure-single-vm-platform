import type { Db } from "./db.ts";
import { randomToken, sha256 } from "./security/random.ts";

// The cookie holds only a random value; the database stores its SHA-256 hash, so someone who
// reads the sessions table cannot use it. "__Host-": HTTPS only, whole site, no Domain.
export const SESSION_COOKIE = "__Host-session";

// Lifetime (to confirm with compliance): 30 minutes without activity, 10 hours at most.
// Between the password and the code: 5 minutes, 5 attempts.
const IDLE_MINUTES = 30;
const MAX_HOURS = 10;
const CODE_MINUTES = 5;
const CODE_ATTEMPTS = 5;

export type SessionUser = {
  id: number;
  email: string;
  name: string;
  isAdmin: boolean; // platform administrator: manages it and sees everything, no organisation, acts in no fund
  isAuditor: boolean; // compliance: reads everything, changes nothing
  organisationId: number | null;
  canPublish: boolean;
};

// The role written in the audit trail with each action
export type Role = "admin" | "auditor" | "user";
export const roleOf = (user: Pick<SessionUser, "isAdmin" | "isAuditor">): Role => (user.isAdmin ? "admin" : user.isAuditor ? "auditor" : "user");

// "code": password checked, waiting for the authenticator code; opens nothing.
// "full": signed in. A new value each time: a value seen before the code is useless after it.
export async function createSession(db: Db, userId: number, kind: "code" | "full"): Promise<string> {
  await db.run(
    `DELETE FROM sessions
      WHERE expires_at < UTC_TIMESTAMP() OR last_seen_at < UTC_TIMESTAMP() - INTERVAL ${IDLE_MINUTES} MINUTE`,
  );
  const token = randomToken();
  const lifetime = kind === "code" ? `${CODE_MINUTES} MINUTE` : `${MAX_HOURS} HOUR`;
  await db.run(
    `INSERT INTO sessions (id, user_id, mfa_pending, created_at, last_seen_at, expires_at)
     VALUES (?, ?, ?, UTC_TIMESTAMP(), UTC_TIMESTAMP(), UTC_TIMESTAMP() + INTERVAL ${lifetime})`,
    [sha256(token), userId, kind === "code"],
  );
  return token;
}

// The signed-in user behind a cookie, or null: unknown, expired, idle, code not given, account or
// organisation deactivated
export async function findSessionUser(db: Db, token: string): Promise<SessionUser | null> {
  const [row] = await db.rows<{
    id: number;
    email: string;
    name: string;
    is_admin: number;
    is_auditor: number;
    organisation_id: number | null;
    can_publish: number;
    stale: number;
  }>(
    `SELECT u.id, u.email, u.name, u.is_admin, u.is_auditor, u.organisation_id, u.can_publish,
            s.last_seen_at < UTC_TIMESTAMP() - INTERVAL 1 MINUTE AS stale
       FROM sessions s JOIN users u ON u.id = s.user_id
       LEFT JOIN organisations o ON o.id = u.organisation_id
      WHERE s.id = ? AND NOT s.mfa_pending
        AND s.expires_at > UTC_TIMESTAMP()
        AND s.last_seen_at > UTC_TIMESTAMP() - INTERVAL ${IDLE_MINUTES} MINUTE
        AND u.active AND (o.id IS NULL OR o.active)`,
    [sha256(token)],
  );
  if (!row) return null;

  // Activity recorded at most once a minute, not on every request
  if (row.stale) await db.run("UPDATE sessions SET last_seen_at = UTC_TIMESTAMP() WHERE id = ?", [sha256(token)]);

  return {
    id: Number(row.id),
    email: row.email,
    name: row.name,
    isAdmin: Boolean(row.is_admin),
    isAuditor: Boolean(row.is_auditor),
    organisationId: row.organisation_id == null ? null : Number(row.organisation_id),
    canPublish: Boolean(row.can_publish),
  };
}

// Whether a signed-in session still holds, the same conditions as findSessionUser, without counting
// as activity: the live stream asks now and then, and an open tab must not keep a session alive
export async function sessionHolds(db: Db, token: string): Promise<boolean> {
  const rows = await db.rows(
    `SELECT 1 FROM sessions s JOIN users u ON u.id = s.user_id
       LEFT JOIN organisations o ON o.id = u.organisation_id
      WHERE s.id = ? AND NOT s.mfa_pending
        AND s.expires_at > UTC_TIMESTAMP()
        AND s.last_seen_at > UTC_TIMESTAMP() - INTERVAL ${IDLE_MINUTES} MINUTE
        AND u.active AND (o.id IS NULL OR o.active)`,
    [sha256(token)],
  );
  return rows.length > 0;
}

// The user waiting for their code, or null (expired, too many wrong codes, account locked)
export async function findCodeSession(db: Db, token: string): Promise<number | null> {
  const [row] = await db.rows<{ user_id: number }>(
    `SELECT s.user_id FROM sessions s JOIN users u ON u.id = s.user_id
      WHERE s.id = ? AND s.mfa_pending AND s.expires_at > UTC_TIMESTAMP()
        AND u.active AND (u.locked_until IS NULL OR u.locked_until <= UTC_TIMESTAMP())`,
    [sha256(token)],
  );
  return row ? Number(row.user_id) : null;
}

// A wrong code. Returns false when the attempts are used up: back to the password.
export async function recordWrongCode(db: Db, token: string): Promise<boolean> {
  await db.run("UPDATE sessions SET mfa_attempts = mfa_attempts + 1 WHERE id = ?", [sha256(token)]);
  const ended = await db.run("DELETE FROM sessions WHERE id = ? AND mfa_attempts >= ?", [sha256(token), CODE_ATTEMPTS]);
  return ended === 0;
}

export async function deleteSession(db: Db, token: string): Promise<void> {
  await db.run("DELETE FROM sessions WHERE id = ?", [sha256(token)]);
}

// Signs the user out everywhere: new password, new authenticator, account deactivated
export async function deleteUserSessions(db: Db, userId: number): Promise<void> {
  await db.run("DELETE FROM sessions WHERE user_id = ?", [userId]);
}
