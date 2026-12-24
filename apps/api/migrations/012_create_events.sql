-- Business events others may want to react to: request created, taken, status changed, closed,
-- message added... Read by people in a request's history, and by programs: the notification
-- task (step 4) handles each row once and sets processed_at; Kafka in V2.
CREATE TABLE events (
  id           BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  type         VARCHAR(48)     NOT NULL,   -- e.g. request.created, request.status_changed
  fund_id      BIGINT UNSIGNED NULL,
  request_id   BIGINT UNSIGNED NULL,
  author_id    BIGINT UNSIGNED NULL,
  detail       JSON            NULL,
  created_at   DATETIME        NOT NULL DEFAULT (UTC_TIMESTAMP()),
  processed_at DATETIME        NULL,
  KEY events_request (request_id, id),
  KEY events_unprocessed (processed_at, id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;
