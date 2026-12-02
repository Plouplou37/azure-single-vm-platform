-- One row per period of access, no longer one per person and fund: ending an access keeps its row,
-- so the history of who could see a fund, and when, stays in the table.
ALTER TABLE fund_access
  DROP PRIMARY KEY,
  ADD COLUMN id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY FIRST;
