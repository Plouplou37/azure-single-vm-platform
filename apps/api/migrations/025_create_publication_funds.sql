-- The funds a publication targets (target = 'funds'): their current members see it
CREATE TABLE publication_funds (
  publication_id BIGINT UNSIGNED NOT NULL,
  fund_id        BIGINT UNSIGNED NOT NULL,
  PRIMARY KEY (publication_id, fund_id),
  KEY publication_funds_fund (fund_id),
  CONSTRAINT publication_funds_publication_fk FOREIGN KEY (publication_id) REFERENCES publications (id),
  CONSTRAINT publication_funds_fund_fk        FOREIGN KEY (fund_id)        REFERENCES funds (id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;
