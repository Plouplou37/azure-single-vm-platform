-- Organisations: CGP firms, the operating company, external management companies (distributor funds).
-- Informative: what a person can see depends on their fund access, never on their organisation.
CREATE TABLE organisations (
  id         BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  name       VARCHAR(200)                              NOT NULL,
  type       ENUM('cgp','operator','management_company') NOT NULL,
  created_at DATETIME                                  NOT NULL DEFAULT (UTC_TIMESTAMP()),
  UNIQUE KEY organisations_name (name)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb3 COLLATE=utf8mb3_general_ci;
