-- From the accesses given person by person to organisations linked to funds (docs/roles-et-droits.md).
-- Every statement can run again without harm.
--
-- 1. A link for each fund and organisation with at least one person on it (an access in force or
--    starting later, of a user: administrators and auditors have none since 035). Should an
--    organisation have people on both sides of a fund, the manager side wins (ORDER BY, then
--    INSERT IGNORE keeps the first row); its people on the other side keep their access, and the
--    fund's administration page shows them apart, to sort out by hand.
INSERT IGNORE INTO fund_organisations (fund_id, organisation_id, side)
SELECT fa.fund_id, u.organisation_id, fa.side
  FROM fund_access fa JOIN users u ON u.id = fa.user_id
 WHERE u.organisation_id IS NOT NULL AND NOT u.is_admin AND NOT u.is_auditor
   AND (fa.ends_on IS NULL OR fa.ends_on >= UTC_DATE())
 GROUP BY fa.fund_id, u.organisation_id, fa.side
 ORDER BY fa.side = 'manager' DESC;

-- 2. The lead manager chosen before (funds.lead_manager_id) becomes one of the fund's lead managers,
--    on their access in force on the manager side.
UPDATE fund_access fa JOIN funds f ON f.id = fa.fund_id AND f.lead_manager_id = fa.user_id
   SET fa.is_lead = TRUE
 WHERE fa.side = 'manager' AND (fa.ends_on IS NULL OR fa.ends_on >= UTC_DATE());

-- 3. No more read-only level: whoever follows a fund acts in it, on their side.
UPDATE fund_access SET level = 'contributor'
 WHERE level = 'reader' AND (ends_on IS NULL OR ends_on >= UTC_DATE());
