-- Documents: the record of each file; the file itself is on the data disk (/data/files), under
-- storage_key, a random name (never the user's). A document belongs to a fund (one access check);
-- request_id / message_id: what it is attached to. An upload is first unattached (request_id NULL),
-- then attached when the message or the request that carries it is sent.
-- sha256: proves later that the file is the one received. A document is never modified.
CREATE TABLE documents (
  id           BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  fund_id      BIGINT UNSIGNED NOT NULL,
  request_id   BIGINT UNSIGNED NULL,
  message_id   BIGINT UNSIGNED NULL,
  name         VARCHAR(255)    NOT NULL,
  content_type VARCHAR(100)    NOT NULL,
  size         BIGINT UNSIGNED NOT NULL,
  sha256       CHAR(64)        NOT NULL,
  storage_key  CHAR(64)        NOT NULL,
  uploaded_by  BIGINT UNSIGNED NOT NULL,
  created_at   DATETIME        NOT NULL DEFAULT (UTC_TIMESTAMP()),
  UNIQUE KEY documents_storage_key (storage_key),
  KEY documents_fund (fund_id),
  KEY documents_request (request_id),
  KEY documents_message (message_id),
  KEY documents_uploader (uploaded_by, request_id),
  CONSTRAINT documents_fund_fk     FOREIGN KEY (fund_id)     REFERENCES funds (id),
  CONSTRAINT documents_request_fk  FOREIGN KEY (request_id)  REFERENCES requests (id),
  CONSTRAINT documents_message_fk  FOREIGN KEY (message_id)  REFERENCES messages (id),
  CONSTRAINT documents_uploader_fk FOREIGN KEY (uploaded_by) REFERENCES users (id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;
