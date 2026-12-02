-- Single-use links sent by e-mail: account activation (setup, 72 h) and password reset (reset, 1 h).
-- id is the SHA-256 of the token in the link. pending_totp_secret: the authenticator secret shown
-- as a QR code during activation, kept here (encrypted) until the person confirms it with a code.
CREATE TABLE account_tokens (
  id                  CHAR(64)              PRIMARY KEY,
  user_id             BIGINT UNSIGNED       NOT NULL,
  purpose             ENUM('setup','reset') NOT NULL,
  pending_totp_secret VARBINARY(128)        NULL,
  created_at          DATETIME              NOT NULL DEFAULT (UTC_TIMESTAMP()),
  expires_at          DATETIME              NOT NULL,
  used_at             DATETIME              NULL,
  KEY account_tokens_user (user_id),
  CONSTRAINT account_tokens_user_fk FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb3 COLLATE=utf8mb3_general_ci;
