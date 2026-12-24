#!/usr/bin/env bash
# The restore test (REQUIREMENTS.md, backups, "Tested"), on the VM, once a month and after any
# change to the backups. From Cloud Shell, in the clone of the repository:
#   vmrun --scripts @deploy/restore-test.sh
# Fetches the newest database backup that backup.sh recorded (/data/backup-state/sent) from the
# backup storage account (with the VM's identity), checks its SHA-256 against the record, reports
# any file of the account the record does not know, restores it into a throwaway MySQL container
# with no network, then compares it with the live
# database (read with the read-only backup account): the same tables, but those created since the
# backup by a migration, and each one's row count. Nothing is written anywhere else; the container,
# its volume and the downloaded file are removed at the end.
# Last line: RESTORE_OK <file> when the test passed.
set -euo pipefail

cd /opt/platform
set -a; . ./.env; set +a
ACCOUNT="${BACKUP_STORAGE_ACCOUNT:?BACKUP_STORAGE_ACCOUNT is missing in .env}"
NAME=overlook-restore-test
WORK="$(mktemp -d)"
trap 'docker rm -f -v "$NAME" > /dev/null 2>&1 || true; rm -rf "$WORK"' EXIT

# Secrets never go on a command line, which every process sees (Netdata included): the storage
# token in a file only root reads, given to curl by its name; the passwords in the environment.
TOKEN="$(curl -fsS --max-time 10 -H Metadata:true \
  "http://169.254.169.254/metadata/identity/oauth2/token?api-version=2018-02-01&resource=https%3A%2F%2Fstorage.azure.com%2F" |
  python3 -c 'import json, sys; print(json.load(sys.stdin)["access_token"])')"
printf 'Authorization: Bearer %s\n' "$TOKEN" > "$WORK/auth" # WORK: 0700
unset TOKEN
AZ=(-fsS -H @"$WORK/auth" -H "x-ms-version: 2023-11-03")
URL="https://$ACCOUNT.blob.core.windows.net"

# 1. The newest backup that backup.sh sent from this VM, as its record says, with its SHA-256
#    ($SENT, on the data disk, which only root writes; names hold the date:
#    <container>/<year>/<month>/db-<YYYY-MM-DD-HHMM>.sql.gz). Only that record is trusted: the
#    backup account also takes files from the VM's identity, which the api container reaches, so a
#    file planted there (a later name, a dump of someone's making) is never what gets restored.
SENT=/data/backup-state/sent
[ -s "$SENT" ] || { echo "FAILED: no backup recorded in $SENT yet: run /opt/platform/backup.sh now first"; exit 1; }
read -r file path sum <<< "$(awk '{ n = split($1, p, "/"); print p[n], $1, $2 }' "$SENT" | sort | tail -1)"
# When it was taken: its name holds it, in Paris time (backup.sh)
stamp="${file#db-}"
TAKEN="$(TZ=Europe/Paris date -d "${stamp:0:10} ${stamp:11:2}:${stamp:13:2}" +%s)" ||
  { echo "FAILED: no date in the backup's name: $file"; exit 1; }
curl "${AZ[@]}" -o "$WORK/db.sql.gz" "$URL/$path"
[ "$(sha256sum "$WORK/db.sql.gz" | cut -d ' ' -f 1)" = "$sum" ] ||
  { echo "FAILED: $path is not the file backup.sh sent (SHA-256 differs): not restored"; exit 1; }
echo "Backup: $path ($(stat -c %s "$WORK/db.sql.gz") bytes, SHA-256 as recorded)"
# Any database file in the account that the record does not know, since it started: reported
first="$(awk '{ n = split($1, p, "/"); print p[n] }' "$SENT" | sort | head -1)"
for c in six-hourly daily monthly; do
  curl "${AZ[@]}" "$URL/$c?restype=container&comp=list" | grep -o '<Name>[^<]*' | sed "s|<Name>|$c/|"
done | while read -r blob; do
  name="${blob##*/}"
  [[ "$name" =~ ^db-.*\.sql\.gz$ ]] && [[ ! "$name" < "$first" ]] || continue
  grep -q "^$blob " "$SENT" || echo "  WARNING: in the backup account but not sent by backup.sh: $blob"
done

# 2. Restored into a throwaway MySQL, same image as the live one, no network at all
IMAGE="$(docker inspect -f '{{.Config.Image}}' "$(docker compose ps -q mysql)")"
PASSWORD="$(openssl rand -hex 16)"
# -e NAME without a value: docker takes it from this script's environment
MYSQL_ROOT_PASSWORD="$PASSWORD" docker run -d --name "$NAME" --network none -e MYSQL_ROOT_PASSWORD "$IMAGE" > /dev/null
# Ready once the final server listens on 3306 (the first-start server before it does not)
for _ in $(seq 1 90); do
  docker logs "$NAME" 2>&1 | grep -q "ready for connections.*port: 3306" && break
  sleep 2
done
docker logs "$NAME" 2>&1 | grep -q "ready for connections.*port: 3306" || { echo "FAILED: the throwaway MySQL did not start"; exit 1; }
gunzip -c "$WORK/db.sql.gz" | MYSQL_PWD="$PASSWORD" docker exec -i -e MYSQL_PWD "$NAME" mysql -uroot
echo "Restored into a throwaway MySQL ($IMAGE)"

# 3. The tables of the restored copy against the live database's, then each one's row count.
#    The backup account's password goes in on stdin, into mysql's environment.
restored() { MYSQL_PWD="$PASSWORD" docker exec -e MYSQL_PWD "$NAME" mysql -uroot -N -e "$1"; }
live() {
  printf '%s\n' "$DB_BACKUP_PASSWORD" |
    docker compose exec -T mysql sh -c 'read -r MYSQL_PWD && export MYSQL_PWD && exec mysql -ubackup -N -e "$1"' sh "$1"
}
TABLES="SELECT CONCAT(table_schema, '.', table_name) FROM information_schema.tables
  WHERE table_schema IN ('platform', 'platform_audit') AND table_type = 'BASE TABLE'"
restored "$TABLES" | sort > "$WORK/restored-tables"
live "$TABLES" | sort > "$WORK/live-tables"
[ -s "$WORK/restored-tables" ] || { echo "FAILED: the restored copy has no table"; exit 1; }
# A live table missing from the backup: expected when it was created after the backup was taken
# (a migration deployed since), a failure otherwise. Table names come from information_schema.
missing=""
for t in $(comm -13 "$WORK/restored-tables" "$WORK/live-tables"); do
  created="$(live "SELECT COALESCE(UNIX_TIMESTAMP(create_time), 0) FROM information_schema.tables
    WHERE CONCAT(table_schema, '.', table_name) = '$t'")"
  if [ "${created:-0}" -gt "$TAKEN" ]; then echo "  created since the backup: $t"; else missing="$missing $t"; fi
done
[ -z "$missing" ] || { echo "FAILED: tables missing from the backup:$missing"; exit 1; }

# Counted on the tables of both (a table dropped since the backup is only in the copy)
COUNTS="$(comm -12 "$WORK/restored-tables" "$WORK/live-tables" |
  sed "s/.*/SELECT '&', COUNT(*) FROM & UNION ALL/" | sed '$ s/ UNION ALL$//')"
restored "$COUNTS" | sort > "$WORK/restored"
live "$COUNTS" | sort > "$WORK/live"
tables=$(wc -l < "$WORK/restored")
rows=$(awk '{ s += $2 } END { print s }' "$WORK/restored")
echo "$tables tables, $rows rows restored"
# Rows written since the backup make the live counts larger: fewer rows live is only reported,
# as something may have been deleted on purpose since (the purge of uploads never sent)
join "$WORK/restored" "$WORK/live" | awk '$2 > $3 { print "  fewer rows live than in the backup: " $1 " (" $2 " -> " $3 ")" }'
echo "RESTORE_OK $path"
