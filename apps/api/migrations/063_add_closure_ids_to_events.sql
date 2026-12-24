-- The events of the closures rebuilt by 062 get the id of their closure (detail.closureId), as the
-- new ones do, so that the request history finds each one's text in request_closures. A field
-- added, none removed: the version still running keeps reading detail.reason. Matched on the date
-- and the author 062 copied from each event. Only events without a closureId yet: safe to run again.
UPDATE events e
  JOIN request_closures c
    ON c.request_id = e.request_id
   AND ((e.type = 'request.close_proposed' AND c.proposed_at = e.created_at AND c.proposed_by = e.author_id)
     OR (e.type IN ('request.closed', 'request.close_contested') AND c.decided_at = e.created_at AND c.decided_by = e.author_id)
     OR (e.type = 'request.reopened' AND c.reopened_at = e.created_at AND c.reopened_by = e.author_id))
   SET e.detail = JSON_SET(COALESCE(e.detail, JSON_OBJECT()), '$.closureId', c.id)
 WHERE e.type IN ('request.close_proposed', 'request.closed', 'request.close_contested', 'request.reopened')
   AND NOT JSON_CONTAINS_PATH(COALESCE(e.detail, JSON_OBJECT()), 'one', '$.closureId');
