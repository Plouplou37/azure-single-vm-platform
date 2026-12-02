-- Sessions. id is the SHA-256 of the cookie value, never the value itself.
-- mfa_pending: password checked, code not yet; such a session opens nothing and lasts 5 minutes.
CREATE TABLE sessions (
  id           CHAR(64)        PRIMARY KEY,
  user_id      BIGINT UNSIGNED NOT NULL,
  mfa_pending  BOOLEAN         NOT NULL,
  mfa_attempts INT             NOT NULL DEFAULT 0,
  created_at   DATETIME        NOT NULL,
  last_seen_at DATETIME        NOT NULL,
  expires_at   DATETIME        NOT NULL,
  KEY sessions_user (user_id),
  CONSTRAINT sessions_user_fk FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb3 COLLATE=utf8mb3_general_ci;
