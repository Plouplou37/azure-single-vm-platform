-- The funds a conseil is about: one or more, of the same range. Whoever sees one of them sees the
-- conseil (one conversation for all). requests.fund_id keeps the first one, for the events
-- envelope and the version still running.
CREATE TABLE request_funds (
  request_id BIGINT UNSIGNED NOT NULL,
  fund_id    BIGINT UNSIGNED NOT NULL,
  PRIMARY KEY (request_id, fund_id),
  KEY request_funds_fund (fund_id),
  CONSTRAINT request_funds_request_fk FOREIGN KEY (request_id) REFERENCES requests (id),
  CONSTRAINT request_funds_fund_fk    FOREIGN KEY (fund_id)    REFERENCES funds (id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;
