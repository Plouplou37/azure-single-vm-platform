-- Requests: a ticket on a fund, written by the adviser side, handled by the manager side.
-- It belongs to its fund, not to its author: every member of the fund sees it.
-- status: new (not picked up yet), in_progress, waiting_adviser, closed.
-- form: the fields of its type (investment advice: ISIN, direction, amount, rationale).
-- outcome and outcome_reason: set at closure; they document the manager's decision.
CREATE TABLE requests (
  id             BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  fund_id        BIGINT UNSIGNED NOT NULL,
  author_id      BIGINT UNSIGNED NOT NULL,
  assigned_to    BIGINT UNSIGNED NULL,       -- the manager who took it
  type           VARCHAR(32)     NOT NULL,   -- investment_advice, question
  subject        VARCHAR(200)    NOT NULL,
  form           JSON            NULL,
  status         ENUM('new','in_progress','waiting_adviser','closed') NOT NULL DEFAULT 'new',
  outcome        ENUM('followed','partly_followed','not_followed','answered') NULL,
  outcome_reason TEXT            NULL,
  created_at     DATETIME        NOT NULL DEFAULT (UTC_TIMESTAMP()),
  updated_at     DATETIME        NOT NULL DEFAULT (UTC_TIMESTAMP()),
  closed_at      DATETIME        NULL,
  KEY requests_fund_status (fund_id, status),
  KEY requests_updated (updated_at),
  CONSTRAINT requests_fund_fk FOREIGN KEY (fund_id) REFERENCES funds (id),
  CONSTRAINT requests_author_fk FOREIGN KEY (author_id) REFERENCES users (id),
  CONSTRAINT requests_assigned_fk FOREIGN KEY (assigned_to) REFERENCES users (id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;
