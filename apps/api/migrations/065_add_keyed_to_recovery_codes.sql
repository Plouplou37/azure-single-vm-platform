-- Recovery codes are now stored as an HMAC keyed with MFA_ENCRYPTION_KEY (apps/api/src/accounts.ts),
-- so that a copy of the database no longer gives them by trying every possible code. `keyed` marks
-- the rows already converted; the API converts the others (plain SHA-256) when it starts, without
-- knowing the codes. The version still running inserts without the column: its rows stay false and
-- are converted at the next start.
ALTER TABLE recovery_codes ADD COLUMN keyed BOOLEAN NOT NULL DEFAULT FALSE;
