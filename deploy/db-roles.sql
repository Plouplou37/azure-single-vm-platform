-- MySQL accounts of the platform. Run as root by deploy.sh at each deployment:
-- every line can run again without changing anything (IF NOT EXISTS, GRANT).
-- No password here: deploy.sh sets them from /opt/platform/.env and unlocks the accounts.

CREATE DATABASE IF NOT EXISTS platform_audit;

CREATE USER IF NOT EXISTS 'migrate'@'%' ACCOUNT LOCK;
CREATE USER IF NOT EXISTS 'app'@'%' ACCOUNT LOCK;
CREATE USER IF NOT EXISTS 'backup'@'%' ACCOUNT LOCK;

-- migrate: creates and changes the tables (deploy.sh, while migrations run)
GRANT ALL PRIVILEGES ON platform.* TO 'migrate'@'%';
GRANT ALL PRIVILEGES ON platform_audit.* TO 'migrate'@'%';

-- app: the API at runtime. Reads and writes data, never changes the tables.
-- In platform_audit it can only read and add rows: history cannot be rewritten.
GRANT SELECT, INSERT, UPDATE, DELETE ON platform.* TO 'app'@'%';
GRANT SELECT, INSERT ON platform_audit.* TO 'app'@'%';

-- backup: reads everything, writes nothing (mysqldump in backup.sh, and read-only checks: docs/operations.md)
GRANT SELECT, SHOW VIEW, TRIGGER ON platform.* TO 'backup'@'%';
GRANT SELECT, SHOW VIEW, TRIGGER ON platform_audit.* TO 'backup'@'%';
