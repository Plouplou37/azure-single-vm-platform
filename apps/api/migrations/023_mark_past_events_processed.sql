-- The events written before notifications existed are not notified now, weeks later:
-- the notification task only handles what happens from this release on.
UPDATE events SET processed_at = UTC_TIMESTAMP() WHERE processed_at IS NULL;
