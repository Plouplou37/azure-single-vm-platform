-- What the users tell the team about the platform (« Donner mon avis », in the bar of every page):
-- an idea, something missing, a bug. The administrators read them (Administration › Avis des
-- utilisateurs) and mark each one handled once dealt with; a handled one can be reopened. Never
-- deleted.
CREATE TABLE feedback (
  id         BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  user_id    BIGINT UNSIGNED NOT NULL,
  page       VARCHAR(300)    NULL,   -- the address the person was on (/conseils/12), without its query
  body       TEXT            NOT NULL,
  created_at DATETIME        NOT NULL DEFAULT (UTC_TIMESTAMP()),
  handled_at DATETIME        NULL,   -- NULL: still to deal with
  handled_by BIGINT UNSIGNED NULL,
  CONSTRAINT feedback_user_fk    FOREIGN KEY (user_id)    REFERENCES users (id),
  CONSTRAINT feedback_handler_fk FOREIGN KEY (handled_by) REFERENCES users (id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;
