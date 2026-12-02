-- code: the fund's internal code (e.g. FD-012), optional and unique (several funds may have none).
-- Case is ignored in comparisons (utf8mb4_0900_ai_ci): "fd-012" and "FD-012" are the same code.
-- Later, a table of share classes may hold their ISIN and Bloomberg ticker.
ALTER TABLE funds
  ADD COLUMN code VARCHAR(32) NULL AFTER name,
  ADD UNIQUE KEY funds_code (code);
