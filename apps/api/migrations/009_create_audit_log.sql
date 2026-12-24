-- Audit trail: who did what, when, from where. Rows are only ever added.
-- {{audit_log}} is replaced by migrate.ts: platform_audit.audit_log on the VM (a database where the
-- API's account can only read and add rows), audit_log in the main schema elsewhere (dev).
-- No foreign key: the history must survive whatever happens to the rows it talks about.
CREATE TABLE {{audit_log}} (
  id          BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  created_at  DATETIME(3)     NOT NULL DEFAULT (UTC_TIMESTAMP(3)),
  user_id     BIGINT UNSIGNED NULL,          -- who; NULL for a failed sign-in with an unknown address
  user_email  VARCHAR(254)    NULL,          -- copied at the time: still readable if the account changes
  action      VARCHAR(64)     NOT NULL,      -- e.g. fund.access_granted, auth.sign_in
  object_type VARCHAR(32)     NULL,          -- user, organisation, fund…
  object_id   BIGINT UNSIGNED NULL,
  fund_id     BIGINT UNSIGNED NULL,          -- the fund concerned, to filter the trail by fund
  detail      JSON            NULL,          -- the values before and after, or other context
  ip          VARCHAR(45)     NULL,
  KEY audit_created (created_at),
  KEY audit_user (user_id),
  KEY audit_object (object_type, object_id),
  KEY audit_fund (fund_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb3 COLLATE=utf8mb3_general_ci;
