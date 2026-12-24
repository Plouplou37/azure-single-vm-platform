-- Three types of account (docs/roles-et-droits.md): an administrator runs the platform and an
-- auditor reads it; neither belongs to an organisation nor acts in a fund. The API now refuses it;
-- this cleans the accounts created before:
-- 1. their unfinished fund accesses end (last day: yesterday; the rows stay, ended_by NULL = this
--    migration). UTC date: the same as Paris during the day, when deployments run;
-- 2. they leave their organisation, and so stop administering it.
-- Both statements can run again without harm: nothing is left to change the second time.
-- The version still running reads these columns as before: compatible.
UPDATE fund_access fa JOIN users u ON u.id = fa.user_id
   SET fa.ends_on = UTC_DATE() - INTERVAL 1 DAY, fa.ended_at = UTC_TIMESTAMP()
 WHERE (u.is_admin OR u.is_auditor) AND (fa.ends_on IS NULL OR fa.ends_on >= UTC_DATE());

UPDATE users SET organisation_id = NULL, org_admin = FALSE
 WHERE (is_admin OR is_auditor) AND (organisation_id IS NOT NULL OR org_admin);
