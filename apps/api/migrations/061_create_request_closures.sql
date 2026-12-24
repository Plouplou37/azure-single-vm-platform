-- The closures of a conseil (decision D20, docs/requests.md): the manager side proposes one, with an
-- outcome and a conclusion (« Bilan / conclusion »); the adviser side validates or contests it,
-- with a reason; an administrator may reopen a validated one, with a reason. One row per proposal,
-- never deleted: the texts people wrote live here, and the events only point to the row
-- (detail.closureId), never carry them. requests keeps the current outcome (outcome,
-- outcome_reason, closed_at), as it keeps the current form next to request_versions.
CREATE TABLE request_closures (
  id             BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  request_id     BIGINT UNSIGNED NOT NULL,
  version        INT UNSIGNED    NULL,   -- the version in force when proposed (request_versions); NULL for a conseil without one
  outcome        ENUM('followed','partly_followed','not_followed','abandoned','answered') NOT NULL,
  conclusion     TEXT            NOT NULL,
  proposed_by    BIGINT UNSIGNED NOT NULL,
  proposed_at    DATETIME        NOT NULL DEFAULT (UTC_TIMESTAMP()),
  decision       ENUM('validated','contested') NULL,   -- NULL: waiting for the adviser side
  decided_by     BIGINT UNSIGNED NULL,
  decided_at     DATETIME        NULL,
  contest_reason TEXT            NULL,
  reopened_by    BIGINT UNSIGNED NULL,
  reopened_at    DATETIME        NULL,
  reopen_reason  TEXT            NULL,
  KEY request_closures_request (request_id, id),
  CONSTRAINT request_closures_request_fk  FOREIGN KEY (request_id)  REFERENCES requests (id),
  CONSTRAINT request_closures_proposer_fk FOREIGN KEY (proposed_by) REFERENCES users (id),
  CONSTRAINT request_closures_decider_fk  FOREIGN KEY (decided_by)  REFERENCES users (id),
  CONSTRAINT request_closures_reopener_fk FOREIGN KEY (reopened_by) REFERENCES users (id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;
