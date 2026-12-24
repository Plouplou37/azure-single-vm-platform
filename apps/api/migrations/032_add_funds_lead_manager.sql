-- lead_manager_id: the fund's lead manager, chosen by an administrator among the people with a
-- current manager access to the fund. Shown only while that access lasts: an access that ends
-- leaves the column as it is, the pages stop showing them.
ALTER TABLE funds
  ADD COLUMN lead_manager_id BIGINT UNSIGNED NULL AFTER code,
  ADD CONSTRAINT funds_lead_manager_fk FOREIGN KEY (lead_manager_id) REFERENCES users (id);
