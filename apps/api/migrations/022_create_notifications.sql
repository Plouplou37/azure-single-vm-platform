-- In-app notifications: one row per person to tell, for each business event (events table).
-- Created by the notification task (notifications.ts), which reads the events not processed yet.
-- read_at NULL = unread. What it is about (request, fund, who) comes from the event.
CREATE TABLE notifications (
  id         BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  user_id    BIGINT UNSIGNED NOT NULL,
  event_id   BIGINT UNSIGNED NOT NULL,
  created_at DATETIME        NOT NULL DEFAULT (UTC_TIMESTAMP()),
  read_at    DATETIME        NULL,
  UNIQUE KEY notifications_user_event (user_id, event_id),
  KEY notifications_user_unread (user_id, read_at, id),
  CONSTRAINT notifications_user_fk  FOREIGN KEY (user_id)  REFERENCES users (id),
  CONSTRAINT notifications_event_fk FOREIGN KEY (event_id) REFERENCES events (id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;
