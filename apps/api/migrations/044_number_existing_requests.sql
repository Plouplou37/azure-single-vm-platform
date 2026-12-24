-- The requests sent before references existed get one from their id (CON-2026-00003)
UPDATE requests
   SET reference = CONCAT('CON-', YEAR(created_at), '-', LPAD(id, 5, '0')), submitted_at = created_at
 WHERE reference IS NULL AND status <> 'draft';
