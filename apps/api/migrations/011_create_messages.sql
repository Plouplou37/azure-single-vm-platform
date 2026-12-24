-- The discussion thread of a request. The first message is the one written with the request.
-- Never modified or deleted: the thread is part of the record of the advice.
CREATE TABLE messages (
  id         BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  request_id BIGINT UNSIGNED NOT NULL,
  author_id  BIGINT UNSIGNED NOT NULL,
  body       TEXT            NOT NULL,
  created_at DATETIME        NOT NULL DEFAULT (UTC_TIMESTAMP()),
  KEY messages_request (request_id, id),
  CONSTRAINT messages_request_fk FOREIGN KEY (request_id) REFERENCES requests (id),
  CONSTRAINT messages_author_fk FOREIGN KEY (author_id) REFERENCES users (id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;
