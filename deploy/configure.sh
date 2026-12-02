#!/usr/bin/env bash
# Configures the VM with Ansible (ansible/, its README), on the VM itself, as root. Sent through
# Azure Run Command by each deployment, before deploy.sh (.github/workflows/deploy.yml), and by the
# workflow "Check the VM" (.github/workflows/check-vm.yml):
#   configure.sh <commit sha> <owner/repo> <check|apply>
# GH_TOKEN, the workflow's GITHUB_TOKEN (read-only, it expires at the end of the job), is set by a
# line the workflow writes right under the first one: never on a command line.
# check: what would change, shown and not done (--check --diff). apply: done.
# Last line: CONFIGURE_OK <sha> <mode> when the play went through.
set -euo pipefail

SHA="$1"
REPO="$2"
MODE="${3:-check}"
GH_TOKEN="${GH_TOKEN:?GH_TOKEN is set by the workflow (.github/workflows/check-vm.yml)}"
[[ "$MODE" =~ ^(check|apply)$ ]] || { echo "Mode: check or apply, not '$MODE'"; exit 1; }

exec > >(tee -a /var/log/overlook-configure.log) 2>&1 # also kept on the VM
echo "=== $(date -u +%FT%TZ) configure $SHA ($MODE)"

# Ansible from Ubuntu's own repository: no version of ours to keep up, its security updates apply.
# On a new VM, Ubuntu's own updates often hold apt's lock just after the first boot: waited for.
if ! command -v ansible-playbook > /dev/null; then
  apt-get -o DPkg::Lock::Timeout=600 update -q > /dev/null
  DEBIAN_FRONTEND=noninteractive apt-get -o DPkg::Lock::Timeout=600 install -y -q ansible-core > /dev/null
fi
ansible-playbook --version | head -1

# The ansible/ folder of this exact commit
WORK="$(mktemp -d)" # 0700
trap 'rm -rf "$WORK"' EXIT
printf 'Authorization: Bearer %s\n' "$GH_TOKEN" > "$WORK/github-auth"
curl -fsSL -H @"$WORK/github-auth" "https://api.github.com/repos/$REPO/tarball/$SHA" |
  tar -xz -C "$WORK" --strip-components=1 --wildcards '*/ansible/*'

cd "$WORK/ansible"
# The collections at the versions of requirements.yml, in this run's folder only (set first: the
# install and the run both look there)
export ANSIBLE_COLLECTIONS_PATH="$WORK/collections"
ansible-galaxy collection install -r requirements.yml -p "$WORK/collections" > /dev/null
if [ "$MODE" = check ]; then
  ansible-playbook site.yml --check --diff
else
  ansible-playbook site.yml
fi
echo "CONFIGURE_OK $SHA $MODE"
