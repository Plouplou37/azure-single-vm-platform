-- Which organisations a range is open to, and on which side (docs/roles-et-droits.md): the one that
-- manages it (side 'manager', a single one per range: checked by the API) and those that advise it
-- (side 'adviser', one or more). Replaces fund_organisations, which the version still running
-- reads: it stays, no longer written, and a later migration drops it.
-- Removing a link deletes the row (the audit trail keeps it) and ends its people's access.
CREATE TABLE range_organisations (
  range_id        BIGINT UNSIGNED NOT NULL,
  organisation_id BIGINT UNSIGNED NOT NULL,
  side            ENUM('adviser','manager') NOT NULL,
  added_by        BIGINT UNSIGNED NULL,     -- NULL: copied by migration 057 from fund_organisations
  added_at        DATETIME        NOT NULL DEFAULT (UTC_TIMESTAMP()),
  PRIMARY KEY (range_id, organisation_id),
  KEY range_organisations_organisation (organisation_id),
  CONSTRAINT range_organisations_range_fk        FOREIGN KEY (range_id)        REFERENCES fund_ranges (id),
  CONSTRAINT range_organisations_organisation_fk FOREIGN KEY (organisation_id) REFERENCES organisations (id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;
