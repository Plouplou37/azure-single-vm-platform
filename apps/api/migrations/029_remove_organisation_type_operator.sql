-- The management company running the platform is no longer a type of its own: the same version
-- serves any management company, so its organisation becomes a management company like the others.
-- Numbered 029: 024 to 028 are taken by the publications, developed at the same time (migrate.ts
-- applies every file not yet applied, whatever its number).
-- Two statements, by exception to the "one change per file" rule: each one can run again without
-- harm, so a run that stops half-way is fixed by running the file again.
-- The version still running offers the old type in its form: refused from now on (invalid value),
-- for the few seconds until the new version starts.
UPDATE organisations SET type = 'management_company' WHERE type = 'operator';

ALTER TABLE organisations MODIFY type ENUM('cgp','management_company') NOT NULL;
