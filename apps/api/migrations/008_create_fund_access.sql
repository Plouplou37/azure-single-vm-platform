-- Who can see which fund, and on which side. One row per person and fund, managed by administrators.
-- side 'adviser': writes requests (a CGP, or the operating company for a distributor fund);
-- side 'manager': handles them (the operating company, or the external management company).
CREATE TABLE fund_access (
  fund_id  BIGINT UNSIGNED           NOT NULL,
  user_id  BIGINT UNSIGNED           NOT NULL,
  side     ENUM('adviser','manager') NOT NULL,
  added_by BIGINT UNSIGNED           NULL,
  added_at DATETIME                  NOT NULL DEFAULT (UTC_TIMESTAMP()),
  PRIMARY KEY (fund_id, user_id),
  KEY fund_access_user (user_id),
  CONSTRAINT fund_access_fund_fk FOREIGN KEY (fund_id) REFERENCES funds (id),
  CONSTRAINT fund_access_user_fk FOREIGN KEY (user_id) REFERENCES users (id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb3 COLLATE=utf8mb3_general_ci;
