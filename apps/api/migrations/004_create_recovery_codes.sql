-- Recovery codes: 10 per user, given once at activation, each usable once instead of the app code
-- (lost phone). Stored as SHA-256: the codes themselves exist only on the user's side.
CREATE TABLE recovery_codes (
  user_id   BIGINT UNSIGNED NOT NULL,
  code_hash CHAR(64)        NOT NULL,
  used_at   DATETIME        NULL,
  PRIMARY KEY (user_id, code_hash),
  CONSTRAINT recovery_codes_user_fk FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb3 COLLATE=utf8mb3_general_ci;
