#!/usr/bin/env bash
# Deploys one version of the platform on the VM.
# Sent by the GitHub workflow through Azure Run Command (no SSH) and run as root:
#   deploy.sh <commit sha> <owner/repo> <github user> <api image digest> <web image digest>
# The images are pulled by digest (sha256:…), as the workflow built them: a tag moved on GHCR
# since changes nothing to what runs here.
# GH_TOKEN, the workflow's GITHUB_TOKEN (read-only, it expires at the end of the job), is set by a
# line the workflow writes right under the first one of the script it sends: an argument would sit
# on deploy.sh's command line for the whole deployment, where every process sees it (Netdata
# included). The VM keeps no GitHub secret. Secrets never go on a command line here: tokens in
# files only root reads, given to curl by their name; passwords on stdin or in an environment.
set -euo pipefail

SHA="$1"
REPO="$2"
GH_USER="$3"
NEW_API="$4"
NEW_WEB="$5"
GH_TOKEN="${GH_TOKEN:?GH_TOKEN is set by the workflow (.github/workflows/deploy.yml)}"
DIGEST='^sha256:[0-9a-f]{64}$'
[[ "$NEW_API" =~ $DIGEST && "$NEW_WEB" =~ $DIGEST ]] || { echo "The image digests are missing or malformed: stopping"; exit 1; }

cd /opt/platform
exec > >(tee -a /var/log/overlook-deploy.log) 2>&1 # also kept on the VM, for later reading
echo "=== $(date -u +%FT%TZ) deploying $SHA"

[ -f .env ] || { echo "/opt/platform/.env is missing: Ansible makes it (ansible/, role platform), run just before"; exit 1; }
# Secrets made on the VM when missing: nobody types them, nothing carries them (docs/operations.md,
# section 5). The MySQL accounts' passwords are set in MySQL at step 3: to change one, delete its
# line, then deploy. MySQL's root password and MFA_ENCRYPTION_KEY are never changed once written:
# MySQL keeps the first in its files, the second seals the authenticator secrets. Values never
# displayed.
# The root password is read by MySQL only when it creates its files, on an empty /data/mysql: made
# then. Missing next to an existing database, a new one would not open it: stopping.
if ! grep -q "^DB_ROOT_PASSWORD=" .env; then
  if [ -n "$(ls -A /data/mysql 2> /dev/null)" ]; then
    echo "DB_ROOT_PASSWORD is missing and /data/mysql holds a database: stopping (docs/operations.md, section 5)"
    exit 1
  fi
  echo "DB_ROOT_PASSWORD=$(openssl rand -hex 24)" >> .env && echo "DB_ROOT_PASSWORD generated"
fi
for key in DB_MIGRATE_PASSWORD DB_APP_PASSWORD DB_BACKUP_PASSWORD; do
  grep -q "^$key=" .env || { echo "$key=$(openssl rand -hex 24)" >> .env && echo "$key generated"; }
done

# Key Vault (KEY_VAULT in .env, infra/keyvault.tf), with the VM's identity: what the VM cannot make
# again. The token and the values stay in variables and in a folder only root reads, never on a
# command line (Netdata sees the VM's processes). Empty KEY_VAULT: nothing is kept there.
KEY_VAULT="$(sed -n 's/^KEY_VAULT=//p' .env)"
VAULT_SAFE='^[A-Za-z0-9._~@:/+=,-]+$' # written as they are into JSON and into .env: no quote, $ or backslash
VAULT_TMP="$(mktemp -d)"
trap 'rm -rf "$VAULT_TMP"' EXIT # until step 6's trap takes over
vault_token() {
  [ -s "$VAULT_TMP/auth" ] && return 0
  local token
  token="$(curl -fsS --max-time 10 -H Metadata:true \
    "http://169.254.169.254/metadata/identity/oauth2/token?api-version=2018-02-01&resource=https%3A%2F%2Fvault.azure.net" |
    python3 -c 'import json, sys; print(json.load(sys.stdin)["access_token"])')" || return 1
  printf 'Authorization: Bearer %s\n' "$token" > "$VAULT_TMP/auth"
}
# vault_get <name>: the secret's value on stdout; status 3 when the vault has none, 1 on any error
vault_get() {
  vault_token || return 1
  local code
  code="$(curl -sS --max-time 15 -o "$VAULT_TMP/out" -w '%{http_code}' -H @"$VAULT_TMP/auth" \
    "https://$KEY_VAULT.vault.azure.net/secrets/$1?api-version=7.4")" || return 1
  case "$code" in
    200) python3 -c 'import json, sys; print(json.load(open(sys.argv[1]))["value"])' "$VAULT_TMP/out" ;;
    404) return 3 ;;
    *) echo "Key Vault: HTTP $code reading $1" >&2; return 1 ;;
  esac
}
# vault_put <name> <value>: a new version of the secret (the previous ones are kept)
vault_put() {
  [[ "$2" =~ $VAULT_SAFE ]] || { echo "Key Vault: unexpected character in $1" >&2; return 1; }
  vault_token || return 1
  printf '{"value":"%s"}' "$2" > "$VAULT_TMP/body"
  curl -fsS --max-time 15 -o /dev/null -X PUT -H @"$VAULT_TMP/auth" -H "Content-Type: application/json" \
    --data-binary @"$VAULT_TMP/body" "https://$KEY_VAULT.vault.azure.net/secrets/$1?api-version=7.4"
}
if [ -n "$KEY_VAULT" ]; then
  [[ "$KEY_VAULT" =~ ^[a-z0-9-]{3,24}$ ]] || { echo "KEY_VAULT is not a vault's name: stopping"; exit 1; }
  # A missing key (a lost data disk) is taken back from the vault, before a new one is made: a new
  # key would lock every authenticator out
  if ! grep -q "^MFA_ENCRYPTION_KEY=" .env; then
    status=0; copy="$(vault_get mfa-encryption-key)" || status=$?
    case "$status" in
      0) [[ "$copy" =~ ^[0-9a-f]{64}$ ]] || { echo "The copy of MFA_ENCRYPTION_KEY in Key Vault is not a key: stopping"; exit 1; }
         echo "MFA_ENCRYPTION_KEY=$copy" >> .env && echo "MFA_ENCRYPTION_KEY taken back from Key Vault" ;;
      3) ;; # in neither: a first installation, the key is made below
      *) echo "MFA_ENCRYPTION_KEY is missing and Key Vault cannot be read: stopping rather than making a new key"; exit 1 ;;
    esac
  fi
fi
grep -q "^MFA_ENCRYPTION_KEY=" .env || { echo "MFA_ENCRYPTION_KEY=$(openssl rand -hex 32)" >> .env && echo "MFA_ENCRYPTION_KEY generated"; }
if [ -n "$KEY_VAULT" ]; then
  # The vault keeps a copy of the key. The copy is written only when the vault has none: a key
  # that differs from it was changed or made again on the VM, and is the wrong one
  key_now="$(sed -n 's/^MFA_ENCRYPTION_KEY=//p' .env)"
  status=0; copy="$(vault_get mfa-encryption-key)" || status=$?
  case "$status" in
    0) [ "$copy" = "$key_now" ] || { echo "MFA_ENCRYPTION_KEY differs from its copy in Key Vault: stopping (docs/operations.md, \"Secrets in Key Vault\")"; exit 1; } ;;
    3) if vault_put mfa-encryption-key "$key_now"; then echo "MFA_ENCRYPTION_KEY copied to Key Vault"
       else echo "WARNING: MFA_ENCRYPTION_KEY not copied to Key Vault (the VM only reads it: see docs/operations.md, \"Secrets in Key Vault\", first copy)"; fi ;;
    *) echo "WARNING: Key Vault cannot be read, the copy of MFA_ENCRYPTION_KEY is not checked" ;;
  esac
  # The Graph secret: an administrator sets it in the vault, the VM takes it from there. A vault
  # without one gets the one .env holds (written there before the vault existed)
  graph_now="$(sed -n 's/^GRAPH_CLIENT_SECRET=//p' .env)"
  status=0; graph="$(vault_get graph-client-secret)" || status=$?
  case "$status" in
    0) if [ "$graph" != "$graph_now" ]; then
         [[ "$graph" =~ $VAULT_SAFE ]] || { echo "The Graph secret in Key Vault holds an unexpected character: stopping"; exit 1; }
         sed -i --follow-symlinks '/^GRAPH_CLIENT_SECRET=/d' .env # .env is a link to the data disk
         echo "GRAPH_CLIENT_SECRET=$graph" >> .env && echo "GRAPH_CLIENT_SECRET taken from Key Vault"
       fi ;;
    3) if [ -n "$graph_now" ]; then
         if vault_put graph-client-secret "$graph_now"; then echo "GRAPH_CLIENT_SECRET copied to Key Vault"
         else echo "WARNING: GRAPH_CLIENT_SECRET not copied to Key Vault (the VM only reads it: see docs/operations.md, \"Secrets in Key Vault\", first copy)"; fi
       fi ;;
    *) echo "WARNING: Key Vault cannot be read, GRAPH_CLIENT_SECRET stays as it is" ;;
  esac
fi
rm -rf "$VAULT_TMP"
trap - EXIT
# Netdata's page (/monitor): its password, generated the same way (read it from .env through Run
# Command), and its bcrypt hash, the only thing Caddy gets. The hash holds $ signs: written
# between single quotes, read as it is by bash and by docker compose.
grep -q "^MONITOR_PASSWORD=" .env || { echo "MONITOR_PASSWORD=$(openssl rand -hex 16)" >> .env && echo "MONITOR_PASSWORD generated"; }
if ! grep -q "^MONITOR_PASSWORD_HASH=" .env; then
  # The password on stdin, never on a command line
  HASH="$(printf '%s\n' "$(sed -n 's/^MONITOR_PASSWORD=//p' .env)" | docker run --rm -i caddy:2 caddy hash-password)"
  [[ "$HASH" =~ ^[A-Za-z0-9./\$+=]+$ ]] || { echo "MONITOR_PASSWORD not hashed: stopping"; exit 1; }
  echo "MONITOR_PASSWORD_HASH='$HASH'" >> .env && echo "MONITOR_PASSWORD_HASH generated"
fi
set -a; . ./.env; set +a # passwords and DOMAIN; TAG and the digests: the version currently running
PREVIOUS="${TAG:-}"
PREVIOUS_API="${API_DIGEST:-}"
PREVIOUS_WEB="${WEB_DIGEST:-}"
export TAG="$SHA" API_DIGEST="$NEW_API" WEB_DIGEST="$NEW_WEB"

WORK="$(mktemp -d)"
export DOCKER_CONFIG="$WORK/docker" # GHCR login kept in this temporary folder only

# The files the running containers read, kept to be put back if this version fails (step 6)
mkdir -p "$WORK/previous"
for f in docker-compose.yml caddy netdata brand; do
  if [ -e "$f" ]; then cp -a "$f" "$WORK/previous/"; fi
done
NETDATA_CHANGED=""

# 6. Failure, at any step: back to the version that was running. Its files are put back and its
#    containers started again. The migrations already applied stay: each one is written to work
#    with the version before it (apps/api/migrations/README.md). What Ansible applied just before
#    (the system) stays too: no container reads it.
go_back() {
  echo "=== $(date -u +%FT%TZ) $SHA failed: back to ${PREVIOUS:-nothing}"
  docker compose ps
  docker compose logs --tail 30 api web
  [ -n "$PREVIOUS" ] || return 0
  if [ -d brand ]; then find brand -mindepth 1 -delete; fi
  cp -a "$WORK/previous/." . # copied in place, as in step 1: the containers keep seeing the same files
  # Its images: by digest, or by TAG for a version from before the digests (its docker-compose.yml)
  TAG="$PREVIOUS" API_DIGEST="$PREVIOUS_API" WEB_DIGEST="$PREVIOUS_WEB" docker compose up -d --remove-orphans
  docker compose exec -T caddy caddy reload --config /etc/caddy/Caddyfile > /dev/null ||
    echo "WARNING: Caddyfile not reloaded"
  if [ -n "$NETDATA_CHANGED" ]; then docker compose restart netdata > /dev/null; fi
}
finish() {
  local status=$?
  set +e # put back as much as possible, whatever fails now
  if [ "$status" -ne 0 ]; then go_back; fi
  rm -rf "$WORK"
}
trap finish EXIT

printf 'Authorization: Bearer %s\n' "$GH_TOKEN" > "$WORK/github-auth" # WORK: 0700

# 0. Never a version older than the one running: re-running an old job of the workflow would
#    otherwise put it back. Going back is a revert on main, a new commit (docs/operations.md).
#    GitHub says how the two commits stand; when it cannot be asked, the deployment goes on.
if [ -n "$PREVIOUS" ] && [ "$PREVIOUS" != "$SHA" ]; then
  order="$(curl -fsS --max-time 15 -H @"$WORK/github-auth" "https://api.github.com/repos/$REPO/compare/$PREVIOUS...$SHA" |
    python3 -c 'import json, sys; print(json.load(sys.stdin)["status"])')" || order="unknown"
  case "$order" in
    ahead) ;;
    behind) echo "$SHA is older than the version running ($PREVIOUS): not deployed. To go back, revert on main."; exit 1 ;;
    *) echo "WARNING: $SHA not compared with the version running ($PREVIOUS): $order" ;;
  esac
fi

# 1. The deploy/ files of this exact commit: docker-compose.yml, Caddyfile, db-roles.sql,
#    Netdata's settings and the logos. The system (backups, the containers' network guard, the
#    journal) is Ansible's, applied just before (ansible/).
curl -fsSL -H @"$WORK/github-auth" "https://api.github.com/repos/$REPO/tarball/$SHA" |
  tar -xz -C "$WORK" --strip-components=2 --wildcards '*/deploy/*'
cp "$WORK/docker-compose.yml" "$WORK/db-roles.sql" .
mkdir -p caddy
cp "$WORK/caddy/Caddyfile" caddy/
# Netdata's settings (deploy/netdata), mounted file by file in its container: copied in place, so
# that the container keeps seeing the same files. Netdata reads them when it starts: a changed one
# restarts it (step 4).
mkdir -p netdata
for f in netdata.conf health_alarm_notify.conf health-overlook.conf filecheck.conf prometheus.conf httpcheck.conf; do
  cmp -s "$WORK/netdata/$f" "netdata/$f" || { cp "$WORK/netdata/$f" "netdata/$f"; NETDATA_CHANGED=1; }
done
# The management company's logos (logo.svg, icon.svg), served by Caddy under /brand: the folder
# deploy/brand/$BRAND of this commit (BRAND in .env). Without it the folder stays empty and the
# web serves its neutral logos. Emptied, never replaced: Caddy keeps the folder it has mounted.
mkdir -p brand
find brand -mindepth 1 -delete
if [ -n "${BRAND:-}" ]; then
  if [[ "$BRAND" =~ ^[a-z0-9-]+$ ]] && [ -d "$WORK/brand/$BRAND" ]; then
    cp -R "$WORK/brand/$BRAND/." brand/
    echo "Logos: $BRAND"
  else
    echo "WARNING: no folder deploy/brand/$BRAND, neutral logos"
  fi
fi

# 2. The images of this version: web and api from GHCR, the others from Docker Hub at the exact
#    version docker-compose.yml names. An image already here is not downloaded again.
echo "$GH_TOKEN" | docker login ghcr.io -u "$GH_USER" --password-stdin > /dev/null
docker compose pull --quiet
docker logout ghcr.io > /dev/null

# 3. Database: MySQL started (the first time it creates its files: about 30 s),
#    accounts and rights brought up to date, then the migrations not yet applied.
#    The root password is the one the mysql container already holds in its environment.
docker compose up -d --wait --wait-timeout 180 mysql
{
  cat db-roles.sql
  printf "ALTER USER 'migrate'@'%%' IDENTIFIED BY '%s' ACCOUNT UNLOCK;\n" "$DB_MIGRATE_PASSWORD"
  printf "ALTER USER 'app'@'%%' IDENTIFIED BY '%s' ACCOUNT UNLOCK;\n" "$DB_APP_PASSWORD"
  printf "ALTER USER 'backup'@'%%' IDENTIFIED BY '%s' ACCOUNT UNLOCK;\n" "$DB_BACKUP_PASSWORD"
} | docker compose exec -T mysql sh -c 'MYSQL_PWD="$MYSQL_ROOT_PASSWORD" exec mysql -uroot'

# In the migrate service (docker-compose.yml, its DATABASE_URL from .env), not a copy of api:
# api's fixed address is taken
docker compose run --rm --no-deps -T migrate

# 4. The new version starts. A Caddy already running reloads its configuration
#    without cutting connections; a new one reads it when it starts.
CADDY_RUNNING="$(docker compose ps -q caddy)"
docker compose up -d --remove-orphans
if [ -n "$CADDY_RUNNING" ]; then
  docker compose exec -T caddy caddy reload --config /etc/caddy/Caddyfile > /dev/null ||
    echo "WARNING: Caddyfile not reloaded, Caddy keeps its previous configuration"
fi
if [ -n "$NETDATA_CHANGED" ]; then
  docker compose restart netdata > /dev/null || echo "WARNING: Netdata not restarted, it keeps its previous settings"
fi

# 5. Check: the API answers (database included) and the site answers
check() {
  docker compose exec -T "$1" node -e \
    "fetch('$2').then(r => process.exit(r.ok ? 0 : 1), () => process.exit(1))" 2> /dev/null
}
for _ in $(seq 1 20); do
  if check api http://localhost:4000/api/health && check web http://localhost:3000/; then
    # The version running and its images, for the next deployment and docker compose by hand.
    # .env is a link to the data disk: --follow-symlinks edits the real file instead of the link
    sed -i --follow-symlinks '/^\(TAG\|API_DIGEST\|WEB_DIGEST\)=/d' .env &&
      printf 'TAG=%s\nAPI_DIGEST=%s\nWEB_DIGEST=%s\n' "$SHA" "$API_DIGEST" "$WEB_DIGEST" >> .env
    # The images of web and api: this version's only. The next deployment goes back to it if it
    # fails (step 6), and it is here; going back further is a revert on main, which downloads
    # again from GHCR, where every version stays.
    docker image ls --digests --format '{{.Repository}}@{{.Digest}} {{.ID}}' | grep -E '/overlook-(web|api)@' |
      grep -vE "@($API_DIGEST|$WEB_DIGEST) " | cut -d ' ' -f 2 | sort -u | xargs -r docker image rm > /dev/null 2>&1 || true
    # The other images no container uses, made more than 7 days ago (a MySQL or ClamAV replaced)
    docker image prune -af --filter "until=168h" > /dev/null
    docker network prune -f > /dev/null # networks no container uses any more (one renamed in docker-compose.yml)
    echo "DEPLOY_OK $SHA"
    exit 0
  fi
  sleep 3
done

echo "The new version does not answer" # step 6, on the way out
exit 1
