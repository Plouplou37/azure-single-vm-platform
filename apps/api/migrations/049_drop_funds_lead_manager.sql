-- lead_manager_id: replaced by fund_access.is_lead (two lead managers at most, migrations 037 and 038).
-- No version still running reads or writes it.
ALTER TABLE funds DROP FOREIGN KEY funds_lead_manager_fk, DROP COLUMN lead_manager_id;
