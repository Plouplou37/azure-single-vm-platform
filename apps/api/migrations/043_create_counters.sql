-- Numbering: one counter per series (CON-2026…), incremented in the transaction that uses it,
-- so two requests sent at the same moment never get the same reference.
CREATE TABLE counters (
  name  VARCHAR(32)     PRIMARY KEY,
  value BIGINT UNSIGNED NOT NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;
