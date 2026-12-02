-- Who follows a range, among the people of the organisations linked to it: they see every fund of
-- the range and act in it on their organisation's side (side copied from range_organisations).
-- Every visibility rule reads this table (apps/api/src/access.ts). Replaces fund_access, which the
-- version still running reads: it stays, no longer written, and a later migration drops it.
-- One row per period: stopping ends it (ends_on, ended_by, ended_at), the row stays as history.
-- level: always 'contributor' on rows in force ('reader' only on old ended ones, copied from fund_access).
-- is_lead: one of the range's lead managers (two at most, following it on the manager side).
CREATE TABLE range_access (
  id        BIGINT UNSIGNED              AUTO_INCREMENT PRIMARY KEY,
  range_id  BIGINT UNSIGNED              NOT NULL,
  user_id   BIGINT UNSIGNED              NOT NULL,
  side      ENUM('adviser','manager')    NOT NULL,
  level     ENUM('reader','contributor') NOT NULL DEFAULT 'contributor',
  is_lead   BOOLEAN                      NOT NULL DEFAULT FALSE,
  starts_on DATE                         NOT NULL,
  ends_on   DATE                         NULL,
  added_by  BIGINT UNSIGNED              NULL,
  added_at  DATETIME                     NOT NULL DEFAULT (UTC_TIMESTAMP()),
  ended_by  BIGINT UNSIGNED              NULL,
  ended_at  DATETIME                     NULL,
  KEY range_access_range_user (range_id, user_id),
  KEY range_access_user (user_id),
  CONSTRAINT range_access_range_fk FOREIGN KEY (range_id) REFERENCES fund_ranges (id),
  CONSTRAINT range_access_user_fk  FOREIGN KEY (user_id)  REFERENCES users (id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;
