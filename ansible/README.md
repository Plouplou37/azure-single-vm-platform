# Ansible: how the VM is configured

Ansible describes the state the VM must be in. Run again and again, it changes only what differs
("idempotent"): on a VM already right, every task says `ok`, none says `changed`.

| Ansible (this folder) | `deploy/deploy.sh` |
|---|---|
| The system, the same from one version to the next: | What changes with each version: |
| `base`: packages, automatic security updates, clock, firewall, journal, rotation of the platform's logs | `docker-compose.yml`, the Caddyfile, `db-roles.sql`, Netdata's settings, the logos |
| `docker`: Docker Engine, pinned, and its settings | the images, pulled by digest |
| `data_disk`: the data disk on `/data`, never formatted when it holds anything, and its folders | the secrets made on the VM, and Key Vault's copy |
| `platform`: `/opt/platform`, the `.env` and its settings, the backup script and its schedule, the containers' network guard | the migrations, the start, the check |

The secrets are made on the VM (`deploy.sh`) or kept in Key Vault. **Nothing secret ever goes in
this folder.**

## How it runs

On the VM itself, as root, through Azure Run Command: no SSH, no inventory of remote hosts
(`inventory.yml` names `localhost`, `ansible_connection: local`). `deploy/configure.sh` installs
`ansible-core` from Ubuntu's repository, downloads this folder from one commit, installs the
collections of `requirements.yml`, then runs `site.yml`.

- **Each deployment** applies it first (`.github/workflows/deploy.yml`, job `deploy`), then runs
  `deploy.sh`. On a VM already right, it changes nothing. Should it fail, nothing is deployed.
- **"Check the VM"** (`.github/workflows/check-vm.yml`, Actions › Run workflow, on `main`), by hand:
  `check` shows what would change and changes nothing (`--check --diff`); `apply` applies. On a VM
  as this folder describes it, `check` says `changed=0`: anything else is a change made by hand on
  the VM.

The output shows only the tasks that change something or fail, and the recap counts all of them:
Run Command returns only the last 4 KB of output. Each run's output is also kept on the VM, in
`/var/log/overlook-configure.log`.

## Changing a setting

The settings that are not secret are in `group_vars/all.yml` (`platform_env`). Change one in a pull
request: once merged, the deployment writes it into the `.env` and recreates the containers whose
settings changed. The role refuses an empty value, any character but letters, digits, spaces and
`. _ ~ @ : / + = , -`, and the keys `deploy.sh` manages (passwords, keys, `TAG`, the digests). The
Graph secret is set in Key Vault (`docs/operations.md`, section 5).

## Changing a role

A change merged on `main` is applied by the deployment that follows: nothing runs from a branch,
Azure accepts only `main`. The CI checks the syntax (`ansible-playbook --syntax-check`); the review
of the pull request is what checks the rest.

Docker runs with `live-restore`: when it restarts (a change of `daemon.json`, a new patch version
such as 29.9.3 → 29.9.4), the containers keep running. **A new minor or major version of Docker
(29.9 → 29.10) restarts every container** when it is applied: a few dozen seconds without the site.
Merge it at a quiet time.

Rules for every task:
- **A name** (`name:`) that says what it ensures, in English, like the rest of the code.
- **A module, not a shell command**, whenever one exists (`ansible.builtin.apt`, `copy`,
  `template`, `file`, `lineinfile`, `systemd_service`, `community.general.ufw`, `ansible.posix.mount`…).
  A `command`/`shell` task needs `creates:`, `changed_when:` or a check before it, or it says
  `changed` every time.
- **A handler** (`handlers/main.yml`, `notify:`) for a restart that must happen only when a file
  changed (Docker's `daemon.json`, journald's settings).
- **Check mode** must work: a task that cannot run in check mode says so (`check_mode: false` only
  for read-only commands).
- **No diff of the `.env`** (`diff: false`): it would print the whole file, passwords included, in
  the workflow's log.
- **The data disk is formatted only when blank** (role `data_disk`): never loosen that condition.
- **The files a role installs are in its `files/`**, not in `deploy/`: `deploy.sh` no longer
  installs anything on the system.

Documentation: <https://docs.ansible.com/ansible/latest/collections/ansible/builtin/index.html>,
and for each collection module its own page (search its name).

## A new environment

Its `group_vars/all.yml`: `DOMAIN`, `KEY_VAULT`, `FILES_STORAGE_ACCOUNT` and
`BACKUP_STORAGE_ACCOUNT` from Terraform's outputs (`terraform output`), `GRAPH_TENANT_ID` and
`GRAPH_CLIENT_ID` from the app registration that sends the e-mails, the others chosen. No value may
be empty.

## Pinned versions

- `requirements.yml` pins each collection to an exact version: the latest at least two weeks old
  (<https://galaxy.ansible.com>).
- `ansible-core` comes from Ubuntu 24.04's repository, kept up to date by its security updates; the
  CI checks the syntax with the same version.
- Docker: `docker_version` in `group_vars/all.yml`, held so that apt never upgrades it by itself;
  its signing key by its SHA-256 (role `docker`).
