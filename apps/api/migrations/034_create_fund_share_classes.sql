-- The share classes of a fund (A, I, S…): what identifies the fund outside the platform (its
-- official documents, its KID, are per share class). Written by administrators, read by the fund's
-- members. Never deleted: a closed share class is deactivated and stays in the history.
-- isin: one share class only, across every fund; name: once per fund; currency: ISO 4217 (EUR…);
-- bloomberg_ticker: optional, as Bloomberg writes it (e.g. "SANMAXA FP Equity").
CREATE TABLE fund_share_classes (
  id               BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  fund_id          BIGINT UNSIGNED NOT NULL,
  name             VARCHAR(50)     NOT NULL,
  isin             CHAR(12)        NOT NULL,
  bloomberg_ticker VARCHAR(40)     NULL,
  currency         CHAR(3)         NOT NULL,
  active           BOOLEAN         NOT NULL DEFAULT TRUE,
  created_at       DATETIME        NOT NULL DEFAULT (UTC_TIMESTAMP()),
  updated_at       DATETIME        NOT NULL DEFAULT (UTC_TIMESTAMP()),
  UNIQUE KEY fund_share_classes_isin (isin),
  UNIQUE KEY fund_share_classes_name (fund_id, name),
  CONSTRAINT fund_share_classes_fund_fk FOREIGN KEY (fund_id) REFERENCES funds (id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;
