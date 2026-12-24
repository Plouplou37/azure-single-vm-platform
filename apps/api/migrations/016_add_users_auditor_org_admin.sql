-- is_auditor: an account for compliance (RCCI). Sees everything, like an administrator, but the
-- API refuses every change it tries, and every page it reads is recorded in the audit trail.
-- org_admin: administrator of their own organisation. Invites, deactivates and reactivates its
-- accounts, and gives colleagues access to the funds they have themselves (never more).
ALTER TABLE users
  ADD COLUMN is_auditor BOOLEAN NOT NULL DEFAULT FALSE AFTER is_admin,
  ADD COLUMN org_admin  BOOLEAN NOT NULL DEFAULT FALSE AFTER is_auditor;
