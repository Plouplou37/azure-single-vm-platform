-- The side the author wrote from (adviser or manager), recorded with the message: someone's
-- access can change later, the record of who wrote as what must not.
-- NULL for the messages written before this column (the API then shows the current side).
ALTER TABLE messages ADD COLUMN side ENUM('adviser','manager') NULL AFTER author_id;
