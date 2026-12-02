-- is_lead: this person is one of the fund's lead managers (« gérant référent », two at most, among
-- the people who follow it on the manager side: checked by the API). On their access row, so that
-- someone who stops following the fund stops being its lead manager at the same time.
-- Replaces funds.lead_manager_id (a single one), which the version still running reads: it stays,
-- no longer written, and a later migration drops it.
-- Not named "lead": LEAD is a reserved word in MySQL 8 (the LEAD() window function).
ALTER TABLE fund_access ADD COLUMN is_lead BOOLEAN NOT NULL DEFAULT FALSE AFTER level;
