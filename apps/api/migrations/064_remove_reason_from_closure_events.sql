-- The text leaves the four closure events: their conclusion and reasons live in request_closures
-- (061, 062), which each of them names (detail.closureId: 063, and every event written since). The
-- version running reads the texts there. Only an event that names its closure loses its reason;
-- one that does not (none in production on 2026-11-26) keeps it. Safe to run again.
UPDATE events
   SET detail = JSON_REMOVE(detail, '$.reason')
 WHERE type IN ('request.close_proposed', 'request.closed', 'request.close_contested', 'request.reopened')
   AND JSON_CONTAINS_PATH(detail, 'one', '$.closureId')
   AND JSON_CONTAINS_PATH(detail, 'one', '$.reason');
