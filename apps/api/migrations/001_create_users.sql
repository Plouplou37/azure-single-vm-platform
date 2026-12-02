-- Platform accounts, created by an administrator. The person then chooses a password and
-- sets up their authenticator app through a single-use activation link (account_tokens).
CREATE TABLE users (
  id             BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  email          VARCHAR(254)  NOT NULL,
  name           VARCHAR(200)  NOT NULL DEFAULT '',
  password_hash  VARCHAR(255)  NULL,     -- scrypt; NULL until the account is activated
  totp_secret    VARBINARY(128) NULL,    -- authenticator app secret, encrypted with MFA_ENCRYPTION_KEY
  totp_last_step BIGINT        NULL,     -- last code accepted: a code works only once
  is_admin       BOOLEAN       NOT NULL DEFAULT FALSE,
  can_publish    BOOLEAN       NOT NULL DEFAULT FALSE,
  active         BOOLEAN       NOT NULL DEFAULT TRUE,
  failed_logins  INT           NOT NULL DEFAULT 0,  -- wrong passwords or codes in a row
  locked_until   DATETIME      NULL,               -- set after 5 failures, for 15 minutes
  created_at     DATETIME      NOT NULL DEFAULT (UTC_TIMESTAMP()),
  last_login_at  DATETIME      NULL,
  UNIQUE KEY users_email (email)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb3 COLLATE=utf8mb3_general_ci;
