-- outcome: ok, denied (no right to see or do it: an id typed in the URL, an auditor trying a change,
-- a user on an administration page), blocked (a file stopped by the antivirus), failed (wrong
-- password or code). user_role: the role of the person at the time (admin, auditor, org_admin, user).
-- {{audit_log}}, never the bare name: on the VM the table is platform_audit.audit_log (see 009).
ALTER TABLE {{audit_log}}
  ADD COLUMN user_role VARCHAR(16) NULL AFTER user_email,
  ADD COLUMN outcome   ENUM('ok','denied','blocked','failed') NOT NULL DEFAULT 'ok' AFTER action,
  ADD KEY audit_outcome (outcome);
