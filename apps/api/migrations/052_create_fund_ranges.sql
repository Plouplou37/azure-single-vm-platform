-- Fund ranges (« gammes »): management company > range > funds (docs/roles-et-droits.md).
-- Organisations are linked to a range and people follow a range: they see every fund of it.
-- Created by administrators. Never deleted: a range left without funds stays, with its history.
CREATE TABLE fund_ranges (
  id         BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  name       VARCHAR(200) NOT NULL,
  created_at DATETIME     NOT NULL DEFAULT (UTC_TIMESTAMP()),
  UNIQUE KEY fund_ranges_name (name)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;
