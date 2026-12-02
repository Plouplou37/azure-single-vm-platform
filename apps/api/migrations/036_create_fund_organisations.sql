-- Which organisations a fund is open to, and on which side (docs/roles-et-droits.md): the one that
-- manages it (side 'manager', a single one per fund: checked by the API) and those that advise it
-- (side 'adviser', one or more). The side of a person on a fund is their organisation's.
-- Who follows the fund within each organisation stays in fund_access (one row per person, its
-- side copied from here), which every visibility rule already reads.
-- Removing a link deletes the row (the audit trail keeps it) and ends its people's access.
CREATE TABLE fund_organisations (
  fund_id         BIGINT UNSIGNED NOT NULL,
  organisation_id BIGINT UNSIGNED NOT NULL,
  side            ENUM('adviser','manager') NOT NULL,
  added_by        BIGINT UNSIGNED NULL,     -- NULL: created by migration 038 from the accesses before
  added_at        DATETIME        NOT NULL DEFAULT (UTC_TIMESTAMP()),
  PRIMARY KEY (fund_id, organisation_id),
  KEY fund_organisations_organisation (organisation_id),
  CONSTRAINT fund_organisations_fund_fk         FOREIGN KEY (fund_id)         REFERENCES funds (id),
  CONSTRAINT fund_organisations_organisation_fk FOREIGN KEY (organisation_id) REFERENCES organisations (id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;
