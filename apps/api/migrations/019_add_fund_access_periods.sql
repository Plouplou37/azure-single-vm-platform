-- level 'reader': sees the fund and its requests, cannot write; 'contributor': writes too.
-- starts_on / ends_on: first and last day of access, Paris dates, ends_on included; NULL: no end.
-- An access is never deleted: ending it sets ends_on to the day before, with ended_by / ended_at.
-- The rows already there start on the day of the migration (UTC date: never after the Paris one).
ALTER TABLE fund_access
  ADD COLUMN level     ENUM('reader','contributor') NOT NULL DEFAULT 'contributor' AFTER side,
  ADD COLUMN starts_on DATE            NOT NULL DEFAULT (CURRENT_DATE) AFTER level,
  ADD COLUMN ends_on   DATE            NULL AFTER starts_on,
  ADD COLUMN ended_by  BIGINT UNSIGNED NULL,
  ADD COLUMN ended_at  DATETIME        NULL;
