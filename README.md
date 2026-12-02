# azure-single-vm-platform

A production web platform run on **one Azure virtual machine**, from the Terraform code to the runbook. Two people built it and run it; this repository is published to show the infrastructure and DevOps side of the work.

The application, called *Overlook* in the code, is a platform where wealth advisers and fund managers exchange about funds: requests (« conseils ») with their thread and closure, official documents, publications, notifications. It is a Next.js site and an Express API in TypeScript, on MySQL. The screens are in French; the code and the documentation are in English.

## What it shows

- **Infrastructure as code (Terraform, `infra/`).** One environment, no modules, every Azure identity and role in one file (`iam.tf`), custom least-privilege roles (the deployment identity can only read the VM and use Run Command; the scheduler can only start it), state in Azure Storage with Entra sign-in, versioning and soft delete. Applied by a person, never by CI.
- **CI/CD without SSH and without secrets (`.github/workflows/`).** GitHub Actions signs in to Azure with OIDC (a federated credential bound to this repository's IDs), builds the images, pushes them to GHCR and deploys them **by digest** through Azure Run Command. Port 22 is closed. A failed health check puts the previous version back.
- **Configuration management (Ansible, `ansible/`).** Run on the VM itself through Run Command at each deployment, idempotent (`changed=0` on a VM already right), with a manual dry-run workflow.
- **Containers (Docker Compose, `deploy/`).** Caddy (automatic HTTPS), web, api, MySQL 8.4, ClamAV and Netdata on five networks; only Caddy publishes ports; web and MySQL have no way out; read-only containers without capabilities; images pinned and updated through Dependabot.
- **Hardening.** An iptables guard (`DOCKER-USER`) keeps every container but the API away from Azure's metadata service and WireServer; no secret on a command line; secrets made on the VM, the ones it cannot make again kept in Key Vault; MySQL accounts with the least rights, the audit trail in a database the application may only append to.
- **Data.** Backups pushed by the VM with its own identity to immutable Azure storage (7 days, 30 days, 1 year), checked by a restore test into a throwaway container; documents in Blob Storage, scanned by ClamAV first.
- **Monitoring.** Netdata (office only, behind Caddy) with its alerts e-mailed through Microsoft Graph; an Azure Monitor alert when the VM itself is down, silenced during the scheduled morning start.
- **Application security.** Password and TOTP sign-in, hashed session tokens, CSRF and Fetch Metadata checks, one visibility rule for all fund data, an audit trail written in the same transaction as each change, an event outbox for notifications.
- **Documentation.** The decisions and their trade-offs ([REQUIREMENTS.md](REQUIREMENTS.md)), the architecture, and a runbook for every operation, incidents included ([docs/operations.md](docs/operations.md)).

## Architecture

Everything in the Azure box is Terraform (`infra/`), applied by hand from Cloud Shell. Nothing reaches the VM but HTTP and HTTPS: no SSH, the deployment goes through Azure Run Command.

```mermaid
flowchart LR
  users(["Users<br/>office IPs during the build phase"])
  gh["GitHub Actions<br/>checks, images, deployment"]
  ghcr[("GHCR<br/>images by digest")]
  le(["Let's Encrypt"])
  mail(["Alert e-mails<br/>Microsoft Graph, Azure"])

  subgraph azure["Azure subscription"]
    nsg{{"NSG<br/>in: 80 and 443 only"}}
    subgraph vm["VM: Ubuntu 24.04, Docker Compose"]
      host["Host, as root through Run Command<br/>Ansible, deploy.sh, backup.sh<br/>the VM's managed identity"]
      caddy["Caddy<br/>HTTPS"]
      web["web<br/>Next.js"]
      api["api<br/>Express"]
      mysql[("MySQL 8.4")]
      clamav["ClamAV"]
      netdata["Netdata"]
    end
    files[("Blob Storage<br/>documents")]
    backup[("Blob Storage<br/>immutable backups")]
    kv["Key Vault"]
    monitor["Azure Monitor<br/>VM availability alert"]
    auto["Automation<br/>weekday start"]
  end

  users --> nsg --> caddy
  caddy --> web --> api
  caddy --> api
  api --> mysql
  api --> clamav
  api -->|documents| files
  host -->|backups| backup
  host -->|secrets| kv
  gh -->|push| ghcr
  gh -->|"OIDC, then Run Command"| host
  ghcr -->|pull by digest| host
  caddy -.-> le
  netdata -.-> mail
  monitor -.-> mail
  auto -.->|start| host
```

The deployment, on every merge to `main`:

```mermaid
sequenceDiagram
  participant Dev as Developer
  participant GH as GitHub Actions
  participant GHCR
  participant AZ as Azure Run Command
  participant VM
  Dev->>GH: pull request
  GH->>GH: lint, tests, web build, checks of deploy/, ansible/ and infra/
  Dev->>GH: merge on main
  GH->>GHCR: build api and web, push, keep their digests
  GH->>AZ: sign in with OIDC (no secret stored in GitHub)
  AZ->>VM: configure.sh: Ansible, idempotent
  AZ->>VM: deploy.sh with the commit and the digests
  VM->>GHCR: pull the images by digest
  VM->>VM: migrations, new containers, health check
  alt healthy
    VM-->>GH: DEPLOY_OK
  else failed
    VM->>VM: the previous images and files put back
  end
```

The containers' five networks, the firewall layers and the path of a request: [docs/architecture.md](docs/architecture.md).

## Repository

| Path | What it holds |
|---|---|
| `apps/api` | Express API (TypeScript, Node.js 24), port 4000, and its MySQL migrations (`apps/api/migrations`) |
| `apps/web` | Next.js site, port 3000 |
| `infra/` | Terraform: the VM and its disks (`vm.tf`), network, firewall (NSG) and public IP (`network.tf`), start/stop schedule (`schedule.tf`), the e-mail Azure sends when the VM is down (`monitoring.tf`), backup storage account (`backup.tf`), documents' storage account (`files.tf`), Key Vault of the secrets the VM cannot make again (`keyvault.tf`), the Azure identities and every role they hold, GitHub's OIDC deploy identity included (`iam.tf`), state backend (`versions.tf`). Applied by hand with `infra/apply.sh` |
| `ansible/` | The VM's system (D29), applied by each deployment before `deploy.sh`: packages, firewall, the journal (7 days), Docker, the data disk, the `.env` and its settings (`group_vars/all.yml`), the backups (`backup.sh` and its schedule), the containers' network guard (`imds-guard.sh`: only the api container reaches the VM's Azure identity, and no container reaches WireServer). See `ansible/README.md` |
| `deploy/` | What changes with each version: `docker-compose.yml`, `caddy/Caddyfile`, `deploy.sh` (every deployment), `configure.sh` (runs Ansible on the VM), `db-roles.sql` (MySQL accounts), `restore-test.sh` (the monthly restore test), `netdata/` (supervision), `brand/` (each environment's logos), `.env_template` |
| `docs/` | Architecture, operations (the runbook), conseils, roles and rights, database |

## Run locally (Node.js 24, no Docker)

Prerequisites, once:

- Node.js 24, and `make` (on Windows: `winget install ezwinports.make`).
- A MySQL 8.4 server, for example `docker run -d -p 3306:3306 -e MYSQL_ROOT_PASSWORD=... mysql:8.4`, with an empty schema `overlook_dev`.
- `apps/api/.env`: copy `apps/api/.env_template` and fill it in (never committed). `apps/api/.env_dev`, committed, holds the settings with no secret. An empty `DATABASE_URL` starts the API without a database.

```powershell
cd apps
make install                       # the first time, and after a change to package.json
cd api; npm run migrate; cd ..     # create the tables
cd api; npm run cli -- invite-admin you@example.com "Your Name"; cd ..   # a first administrator and its activation link
make dev                           # API http://localhost:4000/api/health + site http://localhost:3000
```

There is no ClamAV locally: only the EICAR test file is refused. E-mails are written in the API's console unless Microsoft Graph is set in `.env`.

Checks, in `apps/api` and `apps/web`: `npm run lint` (type check) and `npm test`. CI runs them too, with the web build and the checks of `deploy/`, `ansible/` and `infra/`.

## Deploying your own

[docs/operations.md](docs/operations.md) has every step (sections 3 and 4). In short, replace the example values first:

- `infra/variables.tf`: `allowed_web_ips` (your office's public IPs), `alert_email`, `github_repository` (the repository allowed to deploy), and `infra/versions.tf` (the state account you create at step 0);
- `infra/admin_ssh.pub`: your own public key (the one here is a throwaway, its private key was never kept);
- `deploy/caddy/Caddyfile`: the same office IPs;
- `ansible/group_vars/all.yml`: domain, company name, storage and Key Vault names, mail settings;
- GitHub: the repository variables `AZURE_CLIENT_ID`, `AZURE_TENANT_ID`, `AZURE_SUBSCRIPTION_ID`, then `DEPLOY_ENABLED=true`. Until then, a push to `main` runs the checks only.

## Documentation

- [REQUIREMENTS.md](REQUIREMENTS.md): the why, the requirements and the decisions.
- [docs/architecture.md](docs/architecture.md): containers, networks, the path of a request, the API's modules, the web's structure.
- [docs/operations.md](docs/operations.md): the runbook: deploying, Terraform, secrets, backups, e-mails, supervision, incidents.
- [docs/database.md](docs/database.md): the tables and their links.
- [docs/requests.md](docs/requests.md) and [docs/roles-and-rights.md](docs/roles-and-rights.md): the application's rules.
- [apps/api/migrations/README.md](apps/api/migrations/README.md): how to write a migration.
- [CLAUDE.md](CLAUDE.md): guidance for coding agents.
