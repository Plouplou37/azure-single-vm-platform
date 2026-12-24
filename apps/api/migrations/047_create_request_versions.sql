-- The successive versions of a conseil's content (nature, instrument lines, rationale): version 1
-- when it is sent, then one per change, by the adviser or the manager side, with its reason.
-- Never changed or deleted: the thread shows each change ("2 % → 3 %"), and the closure refers to
-- the last one. requests.form keeps the version in force.
CREATE TABLE request_versions (
  id         BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  request_id BIGINT UNSIGNED           NOT NULL,
  version    INT UNSIGNED              NOT NULL,
  form       JSON                      NOT NULL,
  author_id  BIGINT UNSIGNED           NOT NULL,
  side       ENUM('adviser','manager') NOT NULL,
  reason     TEXT                      NULL,   -- NULL for version 1 (the conseil as sent)
  created_at DATETIME                  NOT NULL DEFAULT (UTC_TIMESTAMP()),
  UNIQUE KEY request_versions_number (request_id, version),
  CONSTRAINT request_versions_request_fk FOREIGN KEY (request_id) REFERENCES requests (id),
  CONSTRAINT request_versions_author_fk  FOREIGN KEY (author_id)  REFERENCES users (id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;
