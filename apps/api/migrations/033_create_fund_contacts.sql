-- The contacts of a fund: people who need not have an account (custodian, the client's contact…).
-- Written by administrators, read by the fund's members.
CREATE TABLE fund_contacts (
  id         BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  fund_id    BIGINT UNSIGNED NOT NULL,
  name       VARCHAR(200)    NOT NULL,
  role       VARCHAR(100)    NULL,
  email      VARCHAR(254)    NULL,
  phone      VARCHAR(40)     NULL,
  created_at DATETIME        NOT NULL DEFAULT (UTC_TIMESTAMP()),
  updated_at DATETIME        NOT NULL DEFAULT (UTC_TIMESTAMP()),
  KEY fund_contacts_fund (fund_id, id),
  CONSTRAINT fund_contacts_fund_fk FOREIGN KEY (fund_id) REFERENCES funds (id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;
