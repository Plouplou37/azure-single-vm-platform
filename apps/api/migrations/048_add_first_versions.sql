-- The conseils sent before versions existed: their content as sent becomes their version 1
INSERT INTO request_versions (request_id, version, form, author_id, side, created_at)
SELECT r.id, 1, r.form, r.author_id, 'adviser', COALESCE(r.submitted_at, r.created_at)
  FROM requests r
 WHERE r.status <> 'draft' AND r.type = 'investment_advice' AND r.form IS NOT NULL
   AND NOT EXISTS (SELECT 1 FROM request_versions v WHERE v.request_id = r.id);
