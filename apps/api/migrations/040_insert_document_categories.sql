-- The first common categories of official documents; the administrators rename, add, order and
-- deactivate them afterwards. « Autres » (is_default) receives the documents deposited without one.
-- Inserted only when no common category exists yet: running it again changes nothing.
INSERT INTO document_categories (fund_id, name, position, is_default)
SELECT NULL, c.name, c.position, c.is_default
  FROM (
    SELECT 'Prospectus' AS name, 10 AS position, FALSE AS is_default
    UNION ALL SELECT 'DIC PRIIPs (KID)', 20, FALSE
    UNION ALL SELECT 'Reporting mensuel / factsheet', 30, FALSE
    UNION ALL SELECT 'Rapports annuels et semestriels', 40, FALSE
    UNION ALL SELECT 'TPT', 50, FALSE
    UNION ALL SELECT 'DDQ', 60, FALSE
    UNION ALL SELECT 'Autres', 1000, TRUE
  ) c
 WHERE NOT EXISTS (SELECT 1 FROM document_categories WHERE fund_id IS NULL);
