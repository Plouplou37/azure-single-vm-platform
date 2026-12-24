-- A document can now be attached to a publication instead of a request. A publication can target
-- several funds or none: its documents have no fund (fund_id NULL), and who sees them is who sees
-- the publication. Uploaded first unattached (publication_id NULL), attached when the draft is saved.
ALTER TABLE documents
  MODIFY COLUMN fund_id BIGINT UNSIGNED NULL,
  ADD COLUMN publication_id BIGINT UNSIGNED NULL AFTER message_id,
  ADD KEY documents_publication (publication_id),
  ADD CONSTRAINT documents_publication_fk FOREIGN KEY (publication_id) REFERENCES publications (id);
