-- The counters start after those references: the next request of the year never reuses one.
-- Grouped by the very expression it selects (MySQL's only_full_group_by), in a derived table so the
-- ON DUPLICATE KEY part can use its result.
INSERT INTO counters (name, value)
SELECT t.name, t.last FROM (
  SELECT CONCAT('CON-', YEAR(created_at)) AS name, MAX(id) AS last
    FROM requests WHERE reference IS NOT NULL
   GROUP BY CONCAT('CON-', YEAR(created_at))
) AS t
ON DUPLICATE KEY UPDATE value = GREATEST(counters.value, t.last);
