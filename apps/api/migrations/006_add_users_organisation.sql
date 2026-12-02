-- Each person belongs to one organisation (NULL until an administrator sets it)
ALTER TABLE users
  ADD COLUMN organisation_id BIGINT UNSIGNED NULL AFTER email,
  ADD CONSTRAINT users_organisation_fk FOREIGN KEY (organisation_id) REFERENCES organisations (id);
