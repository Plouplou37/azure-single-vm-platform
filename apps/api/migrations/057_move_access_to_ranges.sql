-- From funds to ranges (docs/roles-et-droits.md): each fund becomes a range of its own, with the
-- same name, the same organisations and the same followers, so nobody's access changes. The
-- administrators then put funds together in a range. Every statement can run again without harm.

-- 1. A range for each fund without one, named like it (fund names are unique)
INSERT INTO fund_ranges (name)
SELECT f.name FROM funds f
 WHERE f.range_id IS NULL AND NOT EXISTS (SELECT 1 FROM fund_ranges r WHERE r.name = f.name);

UPDATE funds f JOIN fund_ranges r ON r.name = f.name SET f.range_id = r.id WHERE f.range_id IS NULL;

-- 2. The organisations linked to the fund, linked to its range
INSERT IGNORE INTO range_organisations (range_id, organisation_id, side, added_by, added_at)
SELECT f.range_id, fo.organisation_id, fo.side, fo.added_by, fo.added_at
  FROM fund_organisations fo JOIN funds f ON f.id = fo.fund_id;

-- 3. Every period of following, ended ones included (the history), on the fund's range
INSERT INTO range_access (range_id, user_id, side, level, is_lead, starts_on, ends_on, added_by, added_at, ended_by, ended_at)
SELECT f.range_id, fa.user_id, fa.side, fa.level, fa.is_lead, fa.starts_on, fa.ends_on, fa.added_by, fa.added_at, fa.ended_by, fa.ended_at
  FROM fund_access fa JOIN funds f ON f.id = fa.fund_id
 WHERE NOT EXISTS (SELECT 1 FROM range_access ra WHERE ra.range_id = f.range_id)
 ORDER BY fa.id;
