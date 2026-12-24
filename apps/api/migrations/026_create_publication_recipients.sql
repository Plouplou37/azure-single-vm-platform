-- Who received a publication, and who read it. The recipients are written when it is published
-- (at_publication TRUE): they get the e-mail and are the base of the reading figures. Someone who
-- can see it later (they joined one of its funds) gets a row on their first reading, at_publication FALSE.
-- email_status: NULL when no e-mail was asked for; pending until the e-mail task handles it; then
-- sent, opted_out (unsubscribed), failed, or skipped (account deactivated, publication withdrawn,
-- e-mail sending not set up).
CREATE TABLE publication_recipients (
  publication_id BIGINT UNSIGNED NOT NULL,
  user_id        BIGINT UNSIGNED NOT NULL,
  at_publication BOOLEAN         NOT NULL DEFAULT TRUE,
  email_status   ENUM('pending','sent','opted_out','failed','skipped') NULL,
  emailed_at     DATETIME        NULL,
  read_at        DATETIME        NULL,     -- first reading
  PRIMARY KEY (publication_id, user_id),
  KEY publication_recipients_user (user_id),
  KEY publication_recipients_email (email_status),
  CONSTRAINT publication_recipients_publication_fk FOREIGN KEY (publication_id) REFERENCES publications (id),
  CONSTRAINT publication_recipients_user_fk        FOREIGN KEY (user_id)        REFERENCES users (id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;
