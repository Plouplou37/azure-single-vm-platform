-- Deleting a range (« gamme »), only once it holds no fund (docs/roles-et-droits.md). One that
-- nobody ever followed is deleted; one with past accesses is archived instead, so that its
-- range_access rows (history) keep their range. An archived range shows nowhere and takes no
-- link, follower or fund; its name is freed (renamed when archived). The version still running
-- ignores the column: nothing is archived before the new one starts.
ALTER TABLE fund_ranges ADD COLUMN archived_at DATETIME NULL AFTER created_at;
