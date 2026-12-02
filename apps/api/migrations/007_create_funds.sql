-- Funds. Created by administrators; an inactive fund is hidden from users but nothing is deleted.
CREATE TABLE funds (
  id         BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  name       VARCHAR(200) NOT NULL,
  active     BOOLEAN      NOT NULL DEFAULT TRUE,
  created_at DATETIME     NOT NULL DEFAULT (UTC_TIMESTAMP()),
  UNIQUE KEY funds_name (name)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb3 COLLATE=utf8mb3_general_ci;
