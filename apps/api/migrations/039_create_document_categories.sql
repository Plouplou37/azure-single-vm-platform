-- The categories of a fund's official documents (« documents officiels »: prospectus, KID, reportings…).
-- fund_id NULL: common to every fund, managed by the administrators (040 creates the first ones);
-- otherwise one fund's own, created by its lead managers or an administrator.
-- is_default: « Autres », where a document deposited without a category goes; never deactivated.
-- position: the order of the cards (common ones by position, a fund's own after them, « Autres » last).
-- Never deleted: a category no longer used is deactivated, and still shown while it holds documents.
-- Its name is unique among the common ones and the fund's own: checked by the API.
CREATE TABLE document_categories (
  id         BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  fund_id    BIGINT UNSIGNED NULL,
  name       VARCHAR(100)    NOT NULL,
  position   INT             NOT NULL DEFAULT 500,
  active     BOOLEAN         NOT NULL DEFAULT TRUE,
  is_default BOOLEAN         NOT NULL DEFAULT FALSE,
  created_by BIGINT UNSIGNED NULL,     -- NULL: created by migration 040
  created_at DATETIME        NOT NULL DEFAULT (UTC_TIMESTAMP()),
  updated_at DATETIME        NOT NULL DEFAULT (UTC_TIMESTAMP()),
  KEY document_categories_fund (fund_id, position),
  CONSTRAINT document_categories_fund_fk FOREIGN KEY (fund_id) REFERENCES funds (id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;
