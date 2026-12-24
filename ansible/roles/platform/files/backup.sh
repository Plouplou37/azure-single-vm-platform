#!/usr/bin/env bash
# The backups, on the VM. Installed in /opt/platform by Ansible (role platform), run by cron as root
# (backup.cron, next to this file) at 18:00 Paris time, Monday to Friday, before the VM stops at 18:30.
# By hand, from Run Command:  /opt/platform/backup.sh now
#
# Writes the database into /data/backups, then sends it to the backup storage account
# (infra/backup.tf; its name: BACKUP_STORAGE_ACCOUNT in .env), signed in with the VM's identity:
#   db-<date>.sql.gz         both databases (platform and platform_audit), consistent snapshot
# The documents are not in it: they live in their own storage account (infra/files.tf).
# Containers, by run:
#   18:00                  daily (30 days, cool)
#   first 18:00 of a month monthly (1 year, cold) instead
#   any other hour         six-hourly (7 days, hot): a run by hand, or the four runs a day once
#                          the VM stays on
# A sent file cannot be changed nor deleted before the end of its container's period. Encrypted on
# Azure's disks; read with an Entra account only. Kept 2 days on the VM.
set -euo pipefail

# cron starts it at 16:00 and 17:00 UTC (the VM's clock): one of the two is 18:00 in Paris,
# summer or winter. "now": by hand, whatever the time.
HOUR="$(TZ=Europe/Paris date +%H)"
if [ "${1:-}" != "now" ] && [ "$HOUR" != "18" ]; then exit 0; fi

cd /opt/platform
set -a; . ./.env; set +a # the backup account's password, BACKUP_STORAGE_ACCOUNT
[ -n "${BACKUP_STORAGE_ACCOUNT:-}" ] || { echo "BACKUP_STORAGE_ACCOUNT is missing in .env: no backup (docs/operations.md, \"Backups and restore\")" >&2; exit 1; }
OUT=/data/backups
STATE=/data/backup-state # what the previous runs did
SENT=/data/backup-sent   # its content changes after every complete run: Netdata watches it
NOW="$(TZ=Europe/Paris date +%F-%H%M)"
MONTH="$(TZ=Europe/Paris date +%Y-%m)"
install -d -m 700 "$OUT" "$STATE"
install -d -m 755 "$SENT"
log() { echo "$(date -u +%FT%TZ) $*"; }

# Where this run's files go
if [ "$HOUR" != "18" ]; then
  KIND=six-hourly TIER=Hot
elif [ "$(cat "$STATE/monthly" 2> /dev/null)" != "$MONTH" ]; then
  KIND=monthly TIER=Cold
else
  KIND=daily TIER=Cool
fi

# A token for Azure Storage, from Azure's metadata service, for the VM's identity (id-vm-…, its
# only one, so it needs no naming): only the VM's own processes reach it (the containers are kept
# away, imds-guard.sh). It stays in a file only root reads, given to curl by its name: never on a
# command line, which every process sees (Netdata included).
AUTH="$(mktemp)" # 0600
trap 'rm -f "$AUTH"' EXIT
TOKEN="$(curl -fsS --max-time 10 -H Metadata:true \
  "http://169.254.169.254/metadata/identity/oauth2/token?api-version=2018-02-01&resource=https%3A%2F%2Fstorage.azure.com%2F" |
  python3 -c 'import json, sys; print(json.load(sys.stdin)["access_token"])')"
printf 'Authorization: Bearer %s\n' "$TOKEN" > "$AUTH"
unset TOKEN

# One file, written as .tmp and renamed when complete (set -e and pipefail: reached only on
# success), then sent under <container>/<year>/<month>/. Azure checks its MD5 on arrival.
# Each file sent is recorded with its SHA-256 in $STATE/sent, on the data disk, which only root
# writes: the backup account also takes files from the VM's identity, which the api container
# reaches, so a restore takes only a file of this record (restore-test.sh; docs/operations.md).
send() {
  mv "$OUT/$1.tmp" "$OUT/$1"
  local blob="$KIND/${MONTH/-//}/$1" sum
  sum="$(sha256sum "$OUT/$1" | cut -d ' ' -f 1)"
  curl -fsS --retry 3 -X PUT -T "$OUT/$1" -o /dev/null \
    -H @"$AUTH" -H "x-ms-version: 2023-11-03" -H "x-ms-blob-type: BlockBlob" \
    -H "x-ms-access-tier: $TIER" -H "Content-MD5: $(openssl md5 -binary "$OUT/$1" | base64)" \
    "https://$BACKUP_STORAGE_ACCOUNT.blob.core.windows.net/$blob"
  echo "$blob $sum" >> "$STATE/sent"
  log "sent $blob ($(stat -c %s "$OUT/$1") bytes, $TIER, sha256 $sum)"
}

# 1. Database: a consistent snapshot, users keep working while it runs. The backup account's
#    password goes in on stdin, into mysqldump's environment: never on a command line.
NAME="db-$NOW.sql.gz"
printf '%s\n' "$DB_BACKUP_PASSWORD" |
  docker compose exec -T mysql sh -c 'read -r MYSQL_PWD && export MYSQL_PWD &&
    exec mysqldump -u backup --single-transaction --no-tablespaces --skip-lock-tables --databases platform platform_audit' |
  gzip > "$OUT/$NAME.tmp"
send "$NAME"

# 2. The month's backup is done: the next 18:00 runs of the month go to daily
if [ "$KIND" = monthly ]; then echo "$MONTH" > "$STATE/monthly"; fi

# 3. Done: Netdata sees the folder change (an alert past 74 hours without one, health-overlook.conf)
date -u +%FT%TZ > "$SENT/.last.tmp"
mv "$SENT/.last.tmp" "$SENT/last"

# 4. Clean-up: 2 days on the VM, and the leftovers of an interrupted run
find "$OUT" -maxdepth 1 -type f -not -name '*.tmp' -mtime +2 -delete
find "$OUT" -maxdepth 1 -name '*.tmp' -mmin +360 -delete
