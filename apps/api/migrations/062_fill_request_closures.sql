-- The closures made before request_closures existed, rebuilt from the events that carried them:
--   - each request.close_proposed, with the first request.closed or request.close_contested after
--     it (its decision), then, if validated, the first request.reopened after that;
--   - each request.closed with no proposedBy in its detail: a closure made directly by the manager
--     side, before the adviser side validated them (decision D20), and its reopening.
-- One statement: it adds every row or none. Ordered by date, so ids follow the history.
INSERT INTO request_closures (request_id, version, outcome, conclusion, proposed_by, proposed_at,
                              decision, decided_by, decided_at, contest_reason, reopened_by, reopened_at, reopen_reason)
SELECT request_id, version, outcome, conclusion, proposed_by, proposed_at,
       decision, decided_by, decided_at, contest_reason, reopened_by, reopened_at, reopen_reason
  FROM (
    SELECT p.request_id,
           CASE WHEN JSON_TYPE(JSON_EXTRACT(p.detail, '$.version')) = 'INTEGER' THEN CAST(JSON_EXTRACT(p.detail, '$.version') AS UNSIGNED) END AS version,
           JSON_UNQUOTE(JSON_EXTRACT(p.detail, '$.outcome')) AS outcome,
           CASE WHEN JSON_TYPE(JSON_EXTRACT(p.detail, '$.reason')) = 'STRING' THEN JSON_UNQUOTE(JSON_EXTRACT(p.detail, '$.reason')) ELSE '' END AS conclusion,
           p.author_id AS proposed_by,
           p.created_at AS proposed_at,
           CASE d.type WHEN 'request.closed' THEN 'validated' WHEN 'request.close_contested' THEN 'contested' END AS decision,
           d.author_id AS decided_by,
           d.created_at AS decided_at,
           CASE WHEN d.type = 'request.close_contested' AND JSON_TYPE(JSON_EXTRACT(d.detail, '$.reason')) = 'STRING' THEN JSON_UNQUOTE(JSON_EXTRACT(d.detail, '$.reason')) END AS contest_reason,
           r.author_id AS reopened_by,
           r.created_at AS reopened_at,
           CASE WHEN JSON_TYPE(JSON_EXTRACT(r.detail, '$.reason')) = 'STRING' THEN JSON_UNQUOTE(JSON_EXTRACT(r.detail, '$.reason')) END AS reopen_reason
      FROM events p
      LEFT JOIN events d ON d.id = (SELECT MIN(x.id) FROM events x
                                     WHERE x.request_id = p.request_id AND x.id > p.id
                                       AND x.type IN ('request.closed', 'request.close_contested'))
      LEFT JOIN events r ON d.type = 'request.closed'
                        AND r.id = (SELECT MIN(y.id) FROM events y
                                     WHERE y.request_id = p.request_id AND y.id > d.id AND y.type = 'request.reopened')
     WHERE p.type = 'request.close_proposed'
    UNION ALL
    SELECT c.request_id,
           CASE WHEN JSON_TYPE(JSON_EXTRACT(c.detail, '$.version')) = 'INTEGER' THEN CAST(JSON_EXTRACT(c.detail, '$.version') AS UNSIGNED) END,
           JSON_UNQUOTE(JSON_EXTRACT(c.detail, '$.outcome')),
           CASE WHEN JSON_TYPE(JSON_EXTRACT(c.detail, '$.reason')) = 'STRING' THEN JSON_UNQUOTE(JSON_EXTRACT(c.detail, '$.reason')) ELSE '' END,
           c.author_id,
           c.created_at,
           'validated',
           c.author_id,
           c.created_at,
           NULL,
           r.author_id,
           r.created_at,
           CASE WHEN JSON_TYPE(JSON_EXTRACT(r.detail, '$.reason')) = 'STRING' THEN JSON_UNQUOTE(JSON_EXTRACT(r.detail, '$.reason')) END
      FROM events c
      LEFT JOIN events r ON r.id = (SELECT MIN(y.id) FROM events y
                                     WHERE y.request_id = c.request_id AND y.id > c.id AND y.type = 'request.reopened')
     WHERE c.type = 'request.closed'
       AND NOT JSON_CONTAINS_PATH(COALESCE(c.detail, JSON_OBJECT()), 'one', '$.proposedBy')
  ) AS closures
 ORDER BY proposed_at, request_id;
