# Operations

The runbook of the production VM: deploying, Terraform, secrets, emergency access, documents, backups, e-mails, supervision and incidents. How the pieces fit together is in [architecture.md](architecture.md), and why they were built that way is in [REQUIREMENTS.md](../REQUIREMENTS.md).

1. [Before you start](#1-before-you-start)
2. [Deploying](#2-deploying)
3. [Infrastructure (Terraform)](#3-infrastructure-terraform)
4. [First installation, and rebuilding the VM](#4-first-installation-and-rebuilding-the-vm)
5. [VM settings and secrets](#5-vm-settings-and-secrets)
6. [Root, emergency access and Azure roles](#6-root-emergency-access-and-azure-roles)
7. [Documents and antivirus](#7-documents-and-antivirus)
8. [Backups and restore](#8-backups-and-restore)
9. [E-mails through Microsoft Graph](#9-e-mails-through-microsoft-graph)
10. [Supervision (Netdata)](#10-supervision-netdata)
11. [Incidents in production](#11-incidents-in-production)

## 1. Before you start

Everything below runs from Azure Cloud Shell (Azure portal, `>_` icon, Bash) in a clone of the repository. Nobody connects to the VM over SSH. Commands reach it through Azure Run Command, which runs them as root.

At the start of **every** session. Cloud Shell may start each day from an empty home folder (an "ephemeral" session): the GitHub sign-in and the clone are then to be done again. Your GitHub password does not work for git: `gh` signs you in, with a code to enter at https://github.com/login/device.

```bash
az account set --subscription overlook-prod     # always first: Cloud Shell starts on another subscription, and every command then fails with 403
gh auth status || { gh auth login -h github.com -p https -w && gh auth setup-git; }
[ -d ~/Overlook ] || gh repo clone <owner>/<repository> ~/Overlook
cd ~/Overlook && git checkout main && git pull --ff-only
```

Then define `vmrun` ("Run Command" below).

**The VM runs from 09:30 to 18:30 on weekdays** (`auto_start_time` and `auto_shutdown_time` in `infra/variables.tf`, resources in `infra/schedule.tf`). An Automation runbook starts it Monday to Friday, and the auto-shutdown deallocates it every evening at 18:30, weekends included. Outside those hours:

```bash
az vm start      -g rg-overlook-prod -n vm-overlook-prod
az vm deallocate -g rg-overlook-prod -n vm-overlook-prod   # when you are done: if you started it after 18:30, it stays on until 18:30 the next day
```

**Run Command.** Every command on the VM uses this one template:

```bash
az vm run-command invoke -g rg-overlook-prod -n vm-overlook-prod --command-id RunShellScript \
  --scripts "<...>" --query "value[0].message" -o tsv
```

Define it once per session as a function. The rest of this document only gives the `--scripts` part, as `vmrun --scripts "..."`:

```bash
vmrun() { az vm run-command invoke -g rg-overlook-prod -n vm-overlook-prod --command-id RunShellScript --query "value[0].message" -o tsv "$@"; }
```

- The script runs as root, and not from `/opt/platform`. Start it with `cd /opt/platform` (`docker-compose.yml` and `.env` live there).
- Only the end of the output comes back (about 4 KB), so filter it with `grep` or `tail`.
- `az` does not fail when the script fails. Always read the output.
- Only one Run Command runs at a time on the VM, so do not start one during a deployment.
- `--scripts @deploy/<name>.sh` sends a file of the repository, so it must run from the root of the clone. Otherwise `az` answers `@deploy/<name>.sh: not found`.
- Do not use the portal's "Run command" page: it runs scripts with `sh`, not `bash`, and has no parameters.
- Azure records who ran each command. The output passes through Azure and shows in Cloud Shell, so never print personal data or a secret you do not need.

## 2. Deploying

The workflow `.github/workflows/deploy.yml` ("Build and deploy") runs these jobs:

| When | Jobs |
|---|---|
| Pull request | `test`, for `api` and `web`: `npm ci`, `npm run lint` and `npm test`, plus `npm run build` for web. `check-deploy-files`: `bash -n deploy/*.sh ansible/roles/*/files/*.sh`, `docker compose config`, `caddy validate`, and Ansible's syntax (`ansible-playbook site.yml --syntax-check`, with ansible-core 2.16.3, the VM's, and the collections of `ansible/requirements.yml`). `check-infra`: `terraform fmt -check` and `terraform validate` on `infra/` |
| Push to `main` (a merged pull request), or "Run workflow" on `main` | The same checks, then `images` and `deploy` |

- **`images`** builds `ghcr.io/plouplou37/azure-single-vm-platform-api` and `ghcr.io/plouplou37/azure-single-vm-platform-web`, tags them with the commit SHA, pushes them to GHCR, and hands their digests (`sha256:…`) to `deploy`. They are private, linked to the repository. Nothing is built if a check fails.
- **`deploy`** signs in to Azure with OIDC, using the repository variables `AZURE_CLIENT_ID`, `AZURE_TENANT_ID` and `AZURE_SUBSCRIPTION_ID`. The identity (`infra/iam.tf`) may only read the VM and run a command on it, and Azure accepts it only for workflows running on `main`. The job checks that the VM is on ("Is the VM on?"), configures it with Ansible ("Configure the VM through Run Command (Ansible)", below), then sends `deploy/deploy.sh` through Run Command with the SHA and the two digests as parameters, and the job's `GITHUB_TOKEN`, which is read-only and expires with the job, as a line written into the script sent: a parameter would sit on the script's command line, which every process on the VM sees (Netdata included). The VM keeps no GitHub secret. Success is read from the `DEPLOY_OK <sha>` line that the script prints last.
- **The VM pulls each image by its digest**, never by its tag: a tag can be moved to another image by anything allowed to write packages in the repository (another workflow, for one), a digest names one image's content. Re-running an old job pulls the images that job built.
- **No approval step before a deployment.** GitHub's "Required reviewers" on an environment would need GitHub Enterprise for a private repository; with two people allowed to merge, a merge on `main` is the approval.
- When two pushes come in a row, the second waits for the first.

**If the VM was off** (in the evening or at the weekend), the `deploy` job fails at "Is the VM on?". The images are already on GHCR. Once the VM is on, open the run in the Actions tab and click "Re-run failed jobs".

**First the VM's system, with Ansible** (`ansible/`, its README). The step "Configure the VM through Run Command (Ansible)" sends `deploy/configure.sh` in mode `apply`, with the job's token as a line of the script, like `deploy.sh`. On the VM, as root, it installs `ansible-core` from Ubuntu's repository when missing, downloads `ansible/` of this exact commit and the collections of `requirements.yml`, then applies the playbook:
- `base`: packages, automatic security updates, the clock on UTC, `ufw` (80 and 443 only), the journal's retention, the rotation of `/var/log/overlook-*.log`;
- `docker`: Docker Engine from Docker's repository (its key pinned by SHA-256) at `docker_version`, held so that apt never upgrades it, and its settings (`daemon.json`);
- `data_disk`: the data disk (LUN 1) mounted on `/data` by its UUID, formatted only when nothing at all is on it, and its folders;
- `platform`: `/opt/platform`, the `.env` and its settings (section 5), `backup.sh` and its schedule (section 8), the containers' network guard (section 8).

On a VM already right, it changes nothing. **If it fails, nothing is deployed.** Its output is also kept in `/var/log/overlook-configure.log`. Docker runs with `live-restore`: when it restarts (a change of `daemon.json`, a new patch version of Docker), the containers keep running. **A new minor or major version of Docker (29.9 → 29.10) restarts every container** when it is applied, a few dozen seconds without the site: merge such a pull request at a quiet time.

**"Check the VM"** (`.github/workflows/check-vm.yml`) runs the same by hand: Actions › Check the VM › Run workflow, on `main`. Mode `check` shows what would change and changes nothing: on a VM as `ansible/` describes it, it says `changed=0`, and anything else is a change made by hand on the VM. Mode `apply` applies. Do not run it while a deployment runs.

**What `deploy.sh` does** on the VM, as root, in `/opt/platform`. It installs nothing on the system: that is Ansible's.

1. Stops if `.env` is missing (Ansible makes it). Generates the secrets that are missing, and brings the Key Vault's in step (section 5). Then refuses a commit older than the one running (GitHub's comparison of the two says "behind"): re-running an old job must not take production back. To go back, revert on `main`. When GitHub cannot be asked, it goes on and says so.
2. Downloads the `deploy/` folder of this exact commit: `docker-compose.yml`, the Caddyfile, `db-roles.sql`, Netdata's settings and the logos of `BRAND`.
3. Pulls the images: `web` and `api` from GHCR by their digests, the others from Docker Hub at the exact version `docker-compose.yml` names. An image already on the VM is not downloaded again.
4. Starts MySQL and applies `db-roles.sql` (accounts and grants, with the passwords from `.env`). Then the `migrate` account applies the pending migrations, in the one-off `migrate` service: the api image, on the `data` network only. Never `docker compose run api` by hand: the copy would ask for api's fixed address, already taken; use `docker compose exec api` on the running one.
5. Starts the new version. Caddy reloads its configuration without cutting connections, and Netdata restarts if its settings changed.
6. Checks `/api/health` (database included) and the web for about a minute. On success, it writes `TAG=<sha>`, `API_DIGEST` and `WEB_DIGEST` into `.env`, then removes the `web` and `api` images of every other version (they stay on GHCR), the other unused images made more than 7 days ago, and the networks no container uses any more. The OS disk thus holds one version of the platform, whatever the number of deployments.

**Rollback.** If any step fails, the check included, `deploy.sh` goes back to the version that was running, and the job fails:
- **Put back:** the files the containers read (`docker-compose.yml`, the Caddyfile, Netdata's settings, the logos), saved before step 2. Then the previous images (the `TAG` and digests from before the deployment) start again, Caddy reloads, and Netdata restarts if its settings had changed.
- **Not undone: the migrations.** Undoing one could lose what was written since. That is why every migration must stay compatible with the version still running (`apps/api/migrations/README.md`).
- **Not undone either: what Ansible applied** just before `deploy.sh` (the system, the settings written into `.env`).

On a first installation there is no previous version: nothing is put back. To go back for good, revert the commit on `main` through a pull request. The merge deploys again.

**Reading a deployment afterwards:**

```bash
vmrun --scripts "tail -60 /var/log/overlook-deploy.log"                        # every deployment's output, kept on the VM
vmrun --scripts "cd /opt/platform && docker compose ps && grep ^TAG= .env"      # what runs, and which commit
vmrun --scripts "cd /opt/platform && docker compose logs --tail 50 api 2>&1"
```

**The containers' logs** go to the VM's journal (`journald`, the `logging` setting in `docker-compose.yml`), so they outlive the containers' recreation at each deployment. They are kept 7 days at most, 1 GB at most (`ansible/roles/base/files/journald.conf`, installed by Ansible), and lost with a rebuilt VM. `docker compose logs` reads them as before; to go back in time: `docker compose logs --since 24h api`, or `journalctl CONTAINER_NAME=overlook-api-1 --since yesterday`. Who did what is not there but in the audit trail, in the database.

**Testing the access.** `.github/workflows/azure-access-test.yml` ("Azure access test") is run by hand from the Actions tab (Run workflow, branch `main`). It signs in with OIDC and runs `hostname`, `uptime` and `docker ps` on the VM. Use it after changing the GitHub identity in `infra/iam.tf` or the repository variables.

### Dependency updates (Dependabot)

GitHub's Dependabot opens pull requests that bring the dependencies up to date (`.github/dependabot.yml`):
- **The VM's images** (`deploy/docker-compose.yml`): once a week. MySQL stays on 8.4 and ClamAV on 1.4, patches only.
- **The npm packages** of `apps/api` and `apps/web`: once a month, one pull request per app for the minor versions and patches; a major version comes alone. Two major versions are set aside in `dependabot.yml`, each with its reason: `@types/node` follows the Node.js of the images, and Tailwind 4 needs a branch of its own.
- **The actions of the workflows**, pinned by commit SHA: once a month.

A new release waits 7 days before it is proposed, time for a hijacked package to be found and withdrawn. Nothing is deployed on its own: the pull request passes the checks, and merging it deploys it, like any other. A new MySQL or ClamAV version restarts that container during the deployment: ClamAV then needs about 5 minutes to load its signatures, during which uploads are refused.

**Security fixes** come as soon as a flaw is published, outside these schedules, once "Dependabot alerts" and "Dependabot security updates" are on in the repository's settings (Settings, then "Advanced Security"). Only the repository's owner can turn them on.

The base image of `web` and `api` (`node:24-alpine`) is not in the list: the CI rebuilds both images with `docker build --pull` at every merge, so they always start from its latest patch. `infra/` (Terraform providers) is not in it either: it is applied by hand.

## 3. Infrastructure (Terraform)

`infra/` describes, one file for each part:
- the resource group, network, firewall (NSG), static public IP and DNS label (`network.tf`);
- the VM and its disks (`vm.tf`); what runs on the VM's system is Ansible's (section 2);
- the storage accounts of the documents (`files.tf`) and of the backups (`backup.tf`), and the Key Vault (`keyvault.tf`, section 5);
- the start/stop schedule (`schedule.tf`);
- the e-mail Azure sends when the VM is down (`monitoring.tf`, section 10);
- the platform's Azure identities and every role they hold (`iam.tf`, section 6, "Who holds which Azure role"; the Automation account's own identity is declared with it, in `schedule.tf`);
- the variables (`variables.tf`), the outputs (`outputs.tf`), the provider and the state backend (`versions.tf`).

The CI checks it on every pull request (job `check-infra`: `terraform fmt -check`, then `terraform validate`, without any Azure account), but does **not** apply it. After a change in `infra/` is merged on `main`, apply it by hand from Cloud Shell:

```bash
cd ~/Overlook
git checkout main
bash infra/apply.sh
```

`apply.sh` refuses any branch other than `main`, pulls, selects the `overlook-prod` subscription, runs `terraform init` and `terraform plan`, and applies only after you type `oui`. When the plan changes nothing, it says so and stops, without asking. Read the line `Plan: … to add, … to change, … to destroy`. It must match the change you expect, and nothing on the VM or its disks may be destroyed or replaced (`must be replaced`).
- The data disk and the Key Vault have `prevent_destroy`: Terraform refuses any plan that would delete them.
- The VM has no such guard. A replaced VM is a rebuild (section 4).
- Never change `admin_ssh_key` or `infra/admin_ssh.pub`: that replaces the VM (section 6).
- Moving a resource from one file to another changes nothing in Azure: Terraform knows it by its type and name, not by its file. Renaming it, or moving it into a module, would destroy and recreate it, unless a `moved` block says so.

**One environment, no modules.** `infra/` describes production only, and each resource exists once: the code has no Terraform modules, and only what would differ from one environment to another is a variable (`variables.tf`). A second environment (a test platform) would come this way: one file of values for each (`prod.tfvars`, `recette.tfvars`), the state key given to `terraform init` (`-backend-config`, as a `backend` block takes no variables), and `apply.sh` taking the environment as a parameter.

### Terraform state

The backend is defined in `infra/versions.tf`:
- type `azurerm`;
- resource group `rg-tfstate`, storage account `stoverlooktfstate01`, container `tfstate`, blob `overlook-prod.tfstate`;
- `use_azuread_auth = true`: you sign in with Entra, and no account key is used.

The account was created by hand (step 0) and is not managed by Terraform. The state never goes into Git.

**Locking.** The azurerm backend takes a lease on the state blob for each plan and apply, and releases it at the end. A second plan or apply during that time fails with `Error acquiring the state lock`, which shows the lock's ID. `apply.sh` passes no `-lock-timeout`, so wait for the other run to end and start again. Run by hand, `terraform plan -lock-timeout=5m` waits up to 5 minutes. To see who holds the lock:

```bash
az storage blob show --subscription overlook-prod --auth-mode login \
  --account-name stoverlooktfstate01 --container-name tfstate --name overlook-prod.tfstate \
  --query "{lease: properties.lease, lock: metadata.terraformlockid}"
```

When the state is free, the lease state is `available` and `lock` is `null`. When it is held, the lease state is `leased` and `lock` is base64-encoded JSON (ID, who, operation, when). To decode it, run the same command with `--query metadata.terraformlockid -o tsv | base64 -d`.

An apply that crashed leaves the lock in place, for example when Cloud Shell closed during the apply (it closes after 20 minutes without activity). Once you are sure that no apply is running:

```bash
cd ~/Overlook/infra
export ARM_SUBSCRIPTION_ID=$(az account show --query id -o tsv)
terraform init -reconfigure -input=false
terraform force-unlock <ID>
```

Then run `bash infra/apply.sh` again and read the plan: the interrupted apply may have changed some of the resources. Never use `-lock=false`.

### Step 0 record: the state account and its protection

What exists: resource group `rg-tfstate` and storage account `stoverlooktfstate01`, with container `tfstate`, in the `overlook-prod` subscription. The protection below was set on **2026-11-24** with these commands:

```bash
# Blob versioning on; deleted blobs and containers kept 30 days
az storage account blob-service-properties update --subscription overlook-prod \
  -g rg-tfstate --account-name stoverlooktfstate01 \
  --enable-versioning true \
  --enable-delete-retention true --delete-retention-days 30 \
  --enable-container-delete-retention true --container-delete-retention-days 30

# Previous versions deleted after 30 days (lifecycle rule "versions-30-jours")
cat > policy.json << 'EOF'
{
  "rules": [
    {
      "enabled": true,
      "name": "versions-30-jours",
      "type": "Lifecycle",
      "definition": {
        "filters": { "blobTypes": ["blockBlob"], "prefixMatch": ["tfstate/"] },
        "actions": { "version": { "delete": { "daysAfterCreationGreaterThan": 30 } } }
      }
    }
  ]
}
EOF
az storage account management-policy create --subscription overlook-prod \
  -g rg-tfstate --account-name stoverlooktfstate01 --policy @policy.json

# No account keys, no public access, TLS 1.2 at least
az storage account update --subscription overlook-prod -g rg-tfstate -n stoverlooktfstate01 \
  --allow-shared-key-access false --allow-blob-public-access false --min-tls-version TLS1_2

# Each of the two administrators may read and write the state with their Entra account
SCOPE=$(az storage account show --subscription overlook-prod -g rg-tfstate -n stoverlooktfstate01 --query id -o tsv)
az role assignment create --subscription overlook-prod --assignee <administrator's sign-in address> \
  --role "Storage Blob Data Contributor" --scope "$SCOPE"
```

Because shared keys are disabled, every `az storage blob` and `az storage container` command needs `--auth-mode login`.

### Restoring a previous state version

Each write of the state keeps the previous version for 30 days. A version is useful when the state itself has been damaged, for example by a mistaken `terraform state rm`. To list the versions:

```bash
az storage blob list --subscription overlook-prod --auth-mode login \
  --account-name stoverlooktfstate01 --container-name tfstate \
  --prefix overlook-prod.tfstate --include v \
  --query "[].{version: versionId, current: isCurrentVersion, modified: properties.lastModified}" -o table
```

To restore one, the simplest way is the portal: storage account › Containers › `tfstate` › `overlook-prod.tfstate` › Versions, select the version, then "Make current version". From Cloud Shell, download the version and push it through Terraform, which takes the lock:

```bash
az storage blob download --subscription overlook-prod --auth-mode login \
  --account-name stoverlooktfstate01 --container-name tfstate --name overlook-prod.tfstate \
  --version-id "<version>" --file ~/previous.tfstate
cd ~/Overlook/infra && terraform init -reconfigure -input=false
terraform state push -force ~/previous.tfstate     # -force: the version is older than the current state
```

Then run `bash infra/apply.sh` and read the plan without applying: it shows what differs between the restored state and Azure. A deleted blob or container can be undeleted for 30 days (portal: show deleted blobs or containers, then Undelete).

## 4. First installation, and rebuilding the VM

### First installation

The code refers to step 0 by its number (`infra/versions.tf`, `infra/iam.tf`).

0. **State account.** See "Step 0 record" in section 3. To create it from nothing, before the protection commands there:
   ```bash
   az group create --subscription overlook-prod -n rg-tfstate -l francecentral
   az storage account create --subscription overlook-prod -g rg-tfstate -n stoverlooktfstate01 -l francecentral \
     --sku Standard_LRS --kind StorageV2 --min-tls-version TLS1_2 --allow-blob-public-access false
   # the "Storage Blob Data Contributor" role (section 3) first, then:
   az storage container create --account-name stoverlooktfstate01 -n tfstate --auth-mode login
   ```
1. **Azure resources.** Run `bash infra/apply.sh`. It creates the network, NSG and public IP (`network.tf`), the VM and its two disks (`vm.tf`), the storage accounts of the documents and of the backups (`files.tf`, `backup.tf`), the Key Vault (`keyvault.tf`), the schedule (`schedule.tf`), the VM-down alert (`monitoring.tf`), and the Azure identities with their rights (`iam.tf`). The VM is billed from then on. It starts with nothing of the platform: the first deployment installs everything (step 4).
2. **GitHub variables.** In the repository's Settings › Secrets and variables › Actions › Variables, create `AZURE_CLIENT_ID`, `AZURE_TENANT_ID` and `AZURE_SUBSCRIPTION_ID`. Their values are the outputs printed at the end of the apply (`infra/outputs.tf`), and `terraform output` in `infra/` shows them again. Check them with the "Azure access test" workflow (section 2).
3. **The environment's settings**, in `ansible/group_vars/all.yml` (`platform_env`), through a pull request (section 5, "Changing a setting"). No value may be empty:
   - `DOMAIN`, `KEY_VAULT`, `FILES_STORAGE_ACCOUNT` and `BACKUP_STORAGE_ACCOUNT`: outputs of the apply (`terraform output` in `infra/`). With `FILES_STORAGE_ACCOUNT` set from the start, no document is ever kept on the VM (section 7);
   - `GRAPH_TENANT_ID` and `GRAPH_CLIENT_ID`: the app registration that sends the e-mails (section 9, step 1);
   - `MAIL_FROM`, `COMPANY_NAME` (the management company's name), `BRAND` (its logos, `deploy/brand/<BRAND>`) and `NETDATA_ALERT_TO` (section 10).
4. **First deployment:** the merge of that pull request, or Actions › Build and deploy › Run workflow, on `main`. Ansible first (section 2): it installs Docker, mounts the data disk on `/data` (formatted only when nothing at all is on it) with its folders, and makes `/opt/platform` and the `.env` with the settings of step 3. Then `deploy.sh` generates the secrets (section 5), `DB_ROOT_PASSWORD` included as `/data/mysql` is empty, MySQL creates its files (about 30 s), and `db-roles.sql` and the migrations run. For the key it makes to be copied to the Key Vault at once, grant the VM the right before, and take it back after (section 5, "Setup, once"). The first time, ClamAV takes about 5 minutes to load its signatures, and uploads are refused until then.
5. **First platform administrator:** `invite-admin`, section 6.
6. **E-mails:** the Exchange right and the secret in the Key Vault, section 9.
7. **Backups:** a first backup and the restore test: section 8, "Setup, once".
8. **Alerts:** a test e-mail, section 10.

### Rebuilding the VM

A rebuild happens when the VM is lost or broken beyond repair, or when a Terraform change forces its replacement (the plan shows `azurerm_linux_virtual_machine.vm must be replaced`). It is always a deliberate decision, never something accepted in passing in a plan.

**What survives:**
- **The data disk** (`datadisk-overlook-prod-v2`, 32 GB, `prevent_destroy`), which holds `/data/mysql`, `/data/files`, `/data/secrets` (the `.env`, `MFA_ENCRYPTION_KEY` included, which also has a copy in Key Vault), `/data/caddy` (the HTTPS certificates), `/data/backups` (the last 2 days), `/data/clamav`, `/data/backup-state` and `/data/backup-sent`. The backups themselves are in their own storage account (section 8).
- **The static public IP and its DNS label.** They are a separate resource, so the address stays the same.

**What is lost with the OS disk:** Netdata's history (the Docker volumes `netdata_lib` and `netdata_cache`), the images and container logs, `/var/log/overlook-deploy.log`, `/var/log/overlook-configure.log` and `/var/log/overlook-backup.log`, and the system: Docker, `/etc/cron.d/overlook-backup`, the `overlook-imds-guard` unit, the journal's retention (`/etc/systemd/journald.conf.d/overlook.conf`). Ansible installs the system again at the next deployment.

**Sequence**, in the evening if it can wait:
1. If the VM still runs: a backup (`vmrun --scripts "/opt/platform/backup.sh now"`), then `az vm deallocate` (section 1), so that MySQL stops cleanly rather than with the VM's deletion. Then a snapshot of the data disk, a safety net to delete a week later:
   ```bash
   az snapshot create -g rg-overlook-prod -n snap-datadisk-before-rebuild --source datadisk-overlook-prod-v2
   az snapshot delete -g rg-overlook-prod -n snap-datadisk-before-rebuild   # a week later
   ```
2. `bash infra/apply.sh`. The plan replaces the VM and what hangs on it: the data disk attachment, the role assignments of the deployment identity and of the Automation account, and the shutdown schedule (`5 to add, 0 to change, 5 to destroy`). The VM's identity, `id-vm-overlook-prod`, is a resource of its own: the new VM gets it back, with its rights on the backups, the documents and the Key Vault. Nothing else may be destroyed. Type `oui`. To replace a VM that still exists without any code change, run `terraform plan -replace=azurerm_linux_virtual_machine.vm` by hand in `infra/`, after the same `init` as `apply.sh`.
3. Deploy, a few minutes later (the deployment identity's new role on the VM takes a moment to apply): Actions › Build and deploy › Run workflow on `main`, or "Re-run failed jobs" on a deployment that found the VM off. Ansible finds the data disk on LUN 1. The disk already has a file system, so it is not formatted, only mounted on `/data`. It installs the system and links `/opt/platform/.env` to `/data/secrets/platform.env` again; `deploy.sh` then finds its secrets and the database.
4. Check the site, `/monitor/`, `vmrun --scripts "cd /opt/platform && docker compose ps"`, and "Check the VM" (`check`: `changed=0`).

Expect about 20 minutes of downtime, plus a few minutes before ClamAV accepts uploads. The GitHub variables do not change, because the deployment identity is not part of the VM. Never change `admin_ssh_key` in Terraform: it rebuilds the VM. To replace the key, follow section 6.

### Growing the data disk

The data disk holds the database, the secrets, the certificates, ClamAV's signatures and two days of backups: under 400 MB of its 32 GB in November 2026. Netdata raises its disk space alert well before it is full. To grow it (Azure can grow a disk, never shrink one):

1. Change `disk_size_gb` of `azurerm_managed_disk.data_v2` in `infra/vm.tf` through a pull request, then `bash infra/apply.sh`. The plan shows an update in place, nothing destroyed. Azure usually grows a data disk while the VM runs; if it refuses, deallocate the VM (`az vm deallocate`, section 1), apply, then start it again.
2. Grow the file system to the new size, without unmounting anything:
   ```bash
   vmrun --scripts "resize2fs /dev/disk/azure/scsi1/lun1 && df -h /data"
   ```

## 5. VM settings and secrets

The real file is `/data/secrets/platform.env`, on the data disk, mode 600, readable by root only. `/opt/platform/.env` is a symbolic link to it. Ansible makes both (role `platform`). `deploy/.env_template` lists the names. Values never go into Git and are never displayed.

| Names | Written by | Notes |
|---|---|---|
| `DOMAIN` | Ansible, from `ansible/group_vars/all.yml` | The site's address |
| `DB_ROOT_PASSWORD` | `deploy.sh`, on a first installation | 48 hexadecimal characters, made only when `/data/mysql` is empty: MySQL sets it when it creates its files. Never changed (below) |
| `DB_MIGRATE_PASSWORD`, `DB_APP_PASSWORD`, `DB_BACKUP_PASSWORD` | `deploy.sh`, when missing | 48 hexadecimal characters. `deploy.sh` sets them in MySQL at each deployment. Changing one: below |
| `TAG`, `API_DIGEST`, `WEB_DIGEST` | `deploy.sh` | The commit running, and its two images by digest |
| `MFA_ENCRYPTION_KEY` | `deploy.sh`, when missing | 64 hexadecimal characters, never changed once written. A copy is in Key Vault (below) |
| `MONITOR_PASSWORD`, `MONITOR_PASSWORD_HASH` | `deploy.sh`, when missing | Netdata's page. The bcrypt hash (`caddy hash-password`) is all Caddy gets |
| `KEY_VAULT` | Ansible | The Key Vault, `kv-overlook-prod` (below). Not set: nothing is kept off the VM |
| `GRAPH_TENANT_ID`, `GRAPH_CLIENT_ID`, `MAIL_FROM` | Ansible | Section 9 |
| `GRAPH_CLIENT_SECRET` | `deploy.sh`, from Key Vault | Set in the vault by an administrator (section 9) |
| `NETDATA_ALERT_TO` | Ansible | Section 10 |
| `FILES_STORAGE_ACCOUNT` | Ansible | The documents' storage account, section 7. Not set: the documents stay in `/data/files` |
| `BACKUP_STORAGE_ACCOUNT` | Ansible | The backup storage account, section 8. Not set: no backup |
| `COMPANY_NAME`, `BRAND` | Ansible | The management company's name, which signs the e-mails and shows under the sign-in logo, and the folder `deploy/brand/<BRAND>` of its logos |

**Changing a setting.** The settings that are not secret are in `ansible/group_vars/all.yml` (`platform_env`), committed: none of them is a secret. Change one, or add one, in a pull request. Once it is merged, the deployment writes it into `.env` (Ansible, before `deploy.sh`) and recreates the containers whose settings changed. Ansible refuses, and the deployment stops there:
- an empty value;
- a character other than letters, digits, spaces and `. _ ~ @ : / + = , -` (never `$`, quotes or backslashes);
- the keys `deploy.sh` manages: `TAG`, `API_DIGEST`, `WEB_DIGEST`, the `DB_*_PASSWORD`, `MFA_ENCRYPTION_KEY`, `MONITOR_PASSWORD`, `MONITOR_PASSWORD_HASH` and `GRAPH_CLIENT_SECRET`.

No secret is typed into the `.env`: the passwords and keys are made on the VM, the Graph secret comes from the Key Vault (section 9).

**Changing a secret made on the VM** (one has leaked, or as a routine): delete its line, then run a deployment (Actions › Build and deploy › Run workflow, on `main`), right after. The deployment makes a new one, sets it where it is used, and restarts what reads it. Nobody sees it. Between the two, a container recreated would start without it, so do both back to back.
- A MySQL account (`DB_APP_PASSWORD`, `DB_MIGRATE_PASSWORD` or `DB_BACKUP_PASSWORD`): set in MySQL at step 4 of the deployment (section 2), then the API (or the next backup) uses it. A deployment that fails afterwards goes back to the previous images with the new password, which MySQL already has.
  ```bash
  vmrun --scripts "sed -i '/^DB_APP_PASSWORD=/d' /data/secrets/platform.env"
  ```
- Netdata's page: `/^MONITOR_PASSWORD/d` removes the password and its hash together.
  ```bash
  vmrun --scripts "sed -i '/^MONITOR_PASSWORD/d' /data/secrets/platform.env"
  ```

`DB_ROOT_PASSWORD` and `MFA_ENCRYPTION_KEY` are never changed. Root's password is MySQL's since its files were created: with its line deleted, the next deployment stops (`DB_ROOT_PASSWORD is missing and /data/mysql holds a database`) rather than make a new one, which would not open the database. A new `MFA_ENCRYPTION_KEY` would lock out every authenticator, as it seals their secrets in MySQL; a deleted line is taken back from Key Vault.

### Secrets in Key Vault

The Key Vault `kv-overlook-prod` (`infra/keyvault.tf`, named in `KEY_VAULT`) keeps what the VM cannot make again. Each deployment brings it in step with `.env`, through the VM's identity, before anything else, and prints what it did, never a value:

| Secret | Kept by | At each deployment |
|---|---|---|
| `mfa-encryption-key` | `deploy.sh` | Copies `MFA_ENCRYPTION_KEY` there when the vault has none, if the VM was given the right for it (setup, below); otherwise says so. Takes it back from there when `.env` has none (a lost data disk): the authenticators keep working. Stops when the two differ |
| `graph-client-secret` | an administrator (section 9) | Writes it into `.env` when it changed, which restarts the API and Netdata. The first time, copies the one `.env` holds, as above |

- **The VM only reads the secrets** (its role: `infra/iam.tf`). The `api` container reaches the same identity: with a right to write, it could put a key of its own as the copy that a rebuilt VM takes back. Nobody else holds a role on the vault, except an administrator for the time of a Graph renewal or of bringing back a deleted secret, and the VM for the first copy into a new vault (section 6).
- **A deleted secret** can be brought back for 90 days, by an administrator holding "Key Vault Secrets Officer" for the time needed, as in section 9 (portal: the vault › Secrets › Manage deleted secrets). Each change keeps the previous versions. Purge protection is off: turning it on could never be undone.
- **Reachable** from the VM's subnet and the office's addresses only, like the storage accounts. Cloud Shell is refused.
- **When the vault cannot be read**, the deployment goes on with `.env` as it is and says so, except when `MFA_ENCRYPTION_KEY` is missing: it then stops rather than make a new key.
- **"MFA_ENCRYPTION_KEY differs from its copy in Key Vault"** stops the deployment. The copy is only ever written when the vault has none, so it is the original: the key in `.env` was made again or edited. This happens after a lost data disk if `KEY_VAULT` was set after the first deployment. Take the copy back: delete the line, then deploy again.
  ```bash
  vmrun --scripts "sed -i '/^MFA_ENCRYPTION_KEY=/d' /data/secrets/platform.env"
  ```
  An authenticator set up in between, with the other key, must then be set up again.

**Setup, once,** after the apply that creates the vault (done for `kv-overlook-prod` on 2026-11-26). The VM may only read the vault: for the first copy, an Owner grants it the right to write for one deployment, from Cloud Shell, then takes it back. Azure takes up to 10 minutes to apply a role.
1. Grant the VM the right to write in the vault:
   ```bash
   VM=$(az identity show -g rg-overlook-prod -n id-vm-overlook-prod --query principalId -o tsv)
   SCOPE=$(az keyvault show -n kv-overlook-prod --query id -o tsv)
   az role assignment create --assignee-object-id "$VM" --assignee-principal-type ServicePrincipal --role "Key Vault Secrets Officer" --scope "$SCOPE"
   ```
2. Run a deployment with `KEY_VAULT` in `ansible/group_vars/all.yml`: the merge of the pull request that sets it, or Actions › Build and deploy › Run workflow, on `main`. Its output shows `MFA_ENCRYPTION_KEY copied to Key Vault`, and `GRAPH_CLIENT_SECRET copied to Key Vault` when `.env` held one.
3. Take the right back, in the same session: `az role assignment delete --assignee "$VM" --role "Key Vault Secrets Officer" --scope "$SCOPE"`.

## 6. Root, emergency access and Azure roles

- **No root password.** On Azure's Ubuntu image the root account is locked. Nobody signs in as root.
- **Emergency account `overlookadmin`** (`admin_username` in `infra/variables.tf`). Terraform created it with the public key `infra/admin_ssh.pub`. It accepts the SSH key only (`disable_password_authentication = true`) and has sudo. Port 22 is closed twice: by the NSG (`deny-internet` rule) and by `ufw` on the VM. The matching private key is not in the repository.
- **In practice, root is an Azure role.** Whoever may run Run Command on the VM runs anything as root: Owner, Contributor or Virtual Machine Contributor on the subscription or the resource group, and the GitHub identity on this VM only. The portal's "Reset password" (VM › Help, through the VMAccess extension) can also reset a user's password or SSH key. Root access is protected by protecting those Azure accounts.
- **A lost private key** is replaced, never changed through Terraform, which would rebuild the VM. Create a new pair at the office (`ssh-keygen -t ed25519`), then use one of these:
  - portal › VM › Help › Reset password › "Reset SSH public key", user `overlookadmin`;
  - `vmrun --scripts "echo '<new public key>' > /home/overlookadmin/.ssh/authorized_keys"`.

  Leave `infra/admin_ssh.pub` as it is.
- **Serial console.** Boot diagnostics are on (`vm.tf`), so the portal's serial console works without opening any port. It needs a user with a password, and `overlookadmin` has none. First set one through "Reset password" (mode "Reset password", user `overlookadmin`). Port 22 stays closed, so the password only serves the console. Lock it again afterwards with `vmrun --scripts "passwd -l overlookadmin"`; the key keeps working.
- **Emergency platform administrator**, when no administrator can sign in any more (`apps/api/src/cli.ts`). On the VM, the image holds only the compiled code, so the command is `node dist/cli.js` in the `api` container. `npm run cli -- invite-admin` is the form for a PC, against the dev database:
  ```bash
  vmrun --scripts 'cd /opt/platform && docker compose exec -T api node dist/cli.js invite-admin anne@example.com "Anne Martin"'
  ```
  The command creates the account, or resets an existing one (password, authenticator, recovery codes, sessions). It makes the account an administrator, which takes it out of its organisation and its funds, and prints a single-use activation link valid 72 hours. The action is audited as `user.admin_invited_from_server`. Only the people who can run Run Command see the link.

### Who holds which Azure role

`infra/iam.tf` holds the platform's identities and every role they hold. The people's roles are not in Terraform: Terraform runs with them, and a mistaken plan could lock everyone out.

| Who | Role | On | Set by |
|---|---|---|---|
| The two administrators, with their own Entra accounts | Owner | the `overlook-prod` subscription | hand |
| The same | Storage Blob Data Contributor | the state account `stoverlooktfstate01` (step 0, section 3) | hand |
| An IT service provider, if there is one, through an Entra group | Owner, **eligible** (PIM: activated on demand for a few hours, with a reason) | the `overlook-prod` subscription | the company's IT |
| An administrator, during a restore only | Storage Blob Data Reader | the backup account (section 8, "Reading the backups") | hand, then removed |
| An administrator, to bring back a deleted document only | Storage Blob Data Contributor | the container `documents` (section 7, "Bringing back a deleted file") | hand, then removed |
| An administrator, to set the Graph secret only | Key Vault Secrets Officer | the Key Vault `kv-overlook-prod` (section 9, "Setting the secret in the vault") | hand, then removed |
| GitHub Actions (`id-github-deploy-overlook-prod`) | `overlook-prod-deploy-run-command`: read the VM, Run Command | the VM | `iam.tf` |
| The VM (`id-vm-overlook-prod`) | `overlook-prod-backup-writer`: add and read backups, never delete | the backup account | `iam.tf` |
| The VM | `overlook-prod-documents-files`: read, add and delete files, nothing on the container itself | the container `documents` | `iam.tf` |
| The VM | `overlook-prod-vm-secrets`: read secrets, never change or delete | the Key Vault | `iam.tf` |
| The VM, for the first copy into a new vault only | Key Vault Secrets Officer | the Key Vault (section 5, "Secrets in Key Vault") | hand, then removed |
| The Automation account (`aa-overlook-prod`) | `overlook-prod-vm-starter`: read the VM, start it | the VM | `iam.tf` |

Run Command makes its user root on the VM, and so gives the VM's rights too: GitHub Actions, and whoever is Owner or Contributor, can reach the documents, the backups and the vault's secrets through the VM.

Terraform's plans show only the assignments Terraform made. To see them all, from Cloud Shell, now and then and after each restore:

```bash
az role assignment list --subscription overlook-prod --all \
  --query "[].{who:principalName, type:principalType, role:roleDefinitionName, scope:scope}" -o table
```

It lists the active roles only: an eligible one (PIM), such as an IT service provider's, shows in the portal, subscription › Access control (IAM) › Role assignments, column "State". The portal's "Scope" column also tells a role given on the subscription ("This resource") from one inherited from a management group (none in November 2026). Each line must match the table above (a managed identity shows as its client ID). Any other one needs a known reason. A person's "Storage Blob Data Reader" left on `stoverlookprodbackup`, "Storage Blob Data Contributor" on `documents` or "Key Vault Secrets Officer" on the vault is a forgotten one: remove it (sections 8, 7 and 9).

## 7. Documents and antivirus

The rules are in `apps/api/src/files/` and `apps/api/src/routes/documents.ts`.

- **Accepted files:** PDF, DOCX, XLSX, PPTX, CSV, JPG/JPEG and PNG, 50 MB at most. Office's older formats (`.doc`, `.xls`, `.ppt`) and formats with macros are refused.
- **Checks, in order:** the user follows the active fund (or, for a publication, may publish); the extension is accepted; the size is within the limit; the first bytes match the format (a renamed `.exe` is refused); the antivirus finds nothing. Only then is the file kept and recorded.
- **Antivirus.** The API streams each file to `clamd` in the `clamav` container (port 3310, on the `antivirus` network, never published), with `StreamMaxLength` at 60M. `freshclam`, in the same container, downloads new signatures once a day and keeps them in `/data/clamav`. The container needs 3 to 4 GB of memory and about 5 minutes to load the signatures when it starts. The API also looks for the EICAR test string itself, in every environment.
- **Outcomes:**
  - an infected file is refused (`file_infected`) and recorded as `document.blocked`, with the signature;
  - if `clamd` does not answer or fails, the file is refused (`scan_unavailable`), because a file that was not checked is not kept;
  - without `CLAMAV_HOST`, the production API refuses every upload.
- **Storage:** the container `documents` of the storage account `stoverlookprodfiles` (`infra/files.tf`), since 2026-11-25 (`FILES_STORAGE_ACCOUNT`; empty, the API would fall back on `/data/files`). Files get random 64-character names under two-character folders, never the user's file name. The API signs in with the VM's identity: it is the only container that reaches Azure's metadata service, at its fixed address 10.250.0.10 (`imds-guard.sh`, section 8). `/data/files/tmp` holds uploads still being checked.
- **Nothing is deleted.** An official document removed in the application is archived, a replaced one keeps its old version, and attachments stay. The only deletion is the hourly task's purge of uploads never attached to a message, a publication or an official document, after one day (`document.purged`). A deleted file stays recoverable 30 days in the storage account (soft delete, "Bringing back a deleted file" below), and the account itself 14 days after a deletion. The documents are not in the backups (section 8).
- **Downloads** are always sent as attachments, never opened as a page of the site, and every download is recorded.
- **Checking in production.** If a clean file is accepted, `clamd` answered. If the [EICAR test file](https://www.eicar.org/download-anti-malware-testfile/) is refused and recorded, the refusal path works, but the API catches EICAR itself, so this test alone does not prove that ClamAV is up. ClamAV's logs:
  ```bash
  vmrun --scripts "cd /opt/platform && docker compose logs --tail 20 clamav 2>&1"
  ```

**Bringing back a deleted file.** The case: a document still listed in the application, whose download fails because its file is gone from the storage account. A deleted file can be brought back for 30 days. Nobody may write in the container but the VM, so an Owner of the subscription first grants themselves the right, from Cloud Shell, for the time needed. Azure takes up to 10 minutes to apply it:

```bash
az account set --subscription overlook-prod
SCOPE="$(az storage account show -g rg-overlook-prod -n stoverlookprodfiles --query id -o tsv)/blobServices/default/containers/documents"
ME=$(az ad signed-in-user show --query id -o tsv)
az role assignment create --assignee-object-id "$ME" --assignee-principal-type User --role "Storage Blob Data Contributor" --scope "$SCOPE"
```

1. Find the file's name: the document's `storage_key`, with the read-only query of section 11 (`SELECT id, storage_key FROM platform.documents WHERE id = <id>`, the id being the end of the download link, `/api/documents/<id>`). In the container, the file is `<first two characters>/<storage_key>`.
2. From the office, whose addresses the account accepts (Cloud Shell's are not):
   - **the portal:** storage account `stoverlookprodfiles` › Storage browser › Blob containers › `documents` › "Show deleted blobs" › the folder › the file › Undelete;
   - **or Azure CLI** on the office PC:
     ```powershell
     az storage blob undelete --account-name stoverlookprodfiles -c documents --auth-mode login -n <ab>/<storage_key>
     ```
3. Download the document in the application to check it.

Then remove your access, from Cloud Shell, in the same session (`SCOPE` and `ME` as above). The command of section 6, "Who holds which Azure role", shows that it is gone:

```bash
az role assignment delete --assignee "$ME" --role "Storage Blob Data Contributor" --scope "$SCOPE"
```

That right also opens every document of the container, outside the application and its audit trail: use it for this and nothing else. Both steps are recorded in Azure's activity log.

## 8. Backups and restore

**What runs.** From Monday to Friday at 18:00 Paris time, before the VM stops at 18:30, `/opt/platform/backup.sh` dumps the database into `/data/backups`, then sends it to the backup storage account (`infra/backup.tf`, named in `BACKUP_STORAGE_ACCOUNT`). Cron starts it at 16:00 and 17:00 UTC (`/etc/cron.d/overlook-backup`), and the script runs only when it is 18:00 in Paris. Both are installed by Ansible, from `ansible/roles/platform/files/` (`backup.sh`, `backup.cron`). It signs in with the VM's own Azure identity: no key or password anywhere.

- `db-<date>.sql.gz`: both databases (`platform` and `platform_audit`), as a consistent snapshot taken by the read-only `backup` account.

The documents are not in it: they live in their own storage account, where a deleted file stays recoverable 30 days (section 7).

| Container | Gets | Kept | Storage tier |
|---|---|---|---|
| `six-hourly` | The database, from any run other than the 18:00 one: by hand today, four a day once the VM stays on | 7 days | Hot |
| `daily` | The 18:00 run | 30 days | Cool |
| `monthly` | The first 18:00 run of each month, instead of `daily` | 1 year | Cold |

Files are named `<container>/<year>/<month>/<file>`, and Azure checks each one's MD5 when it arrives. At worst, one working day of data is lost. The VM keeps its own copies 2 days in `/data/backups`. Not in the backups: the documents (section 7), the `.env` (section 5; its `MFA_ENCRYPTION_KEY` has a copy in Key Vault), the HTTPS certificates (Caddy gets new ones), the ClamAV signatures and Netdata's history.

**How they are protected:**
- **Unchangeable.** During its container's period, a file can be neither changed nor deleted while its container's rule stands (immutability). A lifecycle rule deletes it once the period is over. The containers' rules are **left unlocked**, by choice: an Owner of the subscription can still shorten or remove a rule, then delete files. That protects against mistakes and against the VM, not against a hijacked Owner account. Locking (`locked = true` in `infra/backup.tf`) would make the rules permanent, and the files, containers and account undeletable before the end of their periods. It cannot be undone, so it is not done.
- **The VM adds, never deletes.** Its custom role, `overlook-prod-backup-writer` (`infra/iam.tf`), adds and reads files, nothing else.
- **The containers, `api` apart, never get the VM's identity.** Whatever reaches Azure's metadata service (169.254.169.254) from the VM gets a token for it, so the containers are kept away from it: `/opt/platform/imds-guard.sh` (`ansible/roles/platform/files/`, installed by Ansible), run at every boot before Docker starts the containers (a drop-in of `docker.service`), and again once Docker is up (the `overlook-imds-guard` systemd unit), and whenever Ansible changes one of its files. `backup.sh`, run by root on the VM itself, still reaches it, and so does the `api` container, for the documents (section 7): through it, `api` could also add and read backups, never delete one. The same script keeps every container away from WireServer (168.63.129.16, ports 80 and 32526), which hands the VM's agent the extensions' settings, Run Command's parameters included.
- **Read with an Entra account only, and by nobody in normal times.** The account allows no shared key and no public access, and answers only the VM's subnet and the office's addresses (`allowed_web_ips`). Reading needs "Storage Blob Data Reader": being Owner of the subscription is not enough. Nobody holds it permanently (`backup_reader_ids` is empty): an Owner grants it to themselves for the time needed, then removes it ("Reading the backups" below). Both steps are recorded in Azure's activity log.
- **Encrypted on Azure's disks**, like everything Azure stores. That protects the disks, not against an authorised reader, who reads the files as they are. No key of ours is involved, so there is none to lose.
- **Apart from the platform**, in its own resource group, `rg-overlook-prod-backup`.

**Watched.** After every complete run, `backup.sh` renames a file in `/data/backup-sent`. Netdata raises `overlook_backup_too_old` when that folder has not changed for 74 hours (section 10). A run that fails half way does not count. The output of each run is in `/var/log/overlook-backup.log` on the VM.

**Setup, once,** after the first deployment (the apply created the account, its containers and the VM's role):

1. Check that the containers, `api` apart, cannot reach Azure's metadata service. Expected: `blocked` from `clamav`, `reached 200` from `api`:
   ```bash
   vmrun --scripts "cd /opt/platform && docker compose exec -T clamav sh -c \"wget -q -T 3 -O /dev/null --header Metadata:true 'http://169.254.169.254/metadata/instance?api-version=2021-02-01' && echo reached || echo blocked\""
   vmrun --scripts "cd /opt/platform && docker compose exec -T api node -e \"fetch('http://169.254.169.254/metadata/instance?api-version=2021-02-01', {headers: {Metadata: 'true'}, signal: AbortSignal.timeout(3000)}).then(r => console.log('reached', r.status), () => console.log('blocked'))\""
   ```
2. Check that the VM has the account's name: `BACKUP_STORAGE_ACCOUNT` in `ansible/group_vars/all.yml`, the `backup_storage_account` output of the apply (section 5, "Changing a setting").
3. Send a first backup without waiting for 18:00. Outside 18:00, it goes into `six-hourly`:
   ```bash
   vmrun --scripts "/opt/platform/backup.sh now"
   ```
   The output shows `… sent six-hourly/<year>/<month>/db-….sql.gz (… bytes, Hot)`.
4. Nobody can read the backups but the VM, on purpose: see "Reading the backups" below.
5. Run the restore test below on that first backup.

**Reading the backups.** First grant yourself read access, from Cloud Shell, as an Owner of the subscription. Azure takes up to 10 minutes to apply it:

```bash
az account set --subscription overlook-prod
SCOPE=$(az storage account show -g rg-overlook-prod-backup -n stoverlookprodbackup --query id -o tsv)
ME=$(az ad signed-in-user show --query id -o tsv)
az role assignment create --assignee-object-id "$ME" --assignee-principal-type User --role "Storage Blob Data Reader" --scope "$SCOPE"
```

Then read from the office, whose addresses the account accepts. Cloud Shell's addresses are not accepted, so `az storage blob` commands fail there.
- **The portal:** storage account `stoverlookprodbackup` › Storage browser › Blob containers › the container › the file › Download.
- **Or Azure CLI** on the office PC:
  ```powershell
  az storage blob list --account-name stoverlookprodbackup -c daily --auth-mode login --prefix 2026/11/ -o table
  az storage blob download --account-name stoverlookprodbackup -c daily --auth-mode login -n 2026/11/db-2026-11-25-1800.sql.gz -f db.sql.gz
  ```

Once done, remove your access, from Cloud Shell, in the same session (`SCOPE` and `ME` as above):

```bash
az role assignment delete --assignee "$ME" --role "Storage Blob Data Reader" --scope "$SCOPE"
```

The command of section 6, "Who holds which Azure role", shows that it is gone.

A downloaded copy holds all the data in clear. Keep it on an encrypted disk (BitLocker) and delete it once done. A restore onto the VM needs none of this: the VM reads the backups with its own identity.

**Restore test, once a month and after any change to the backups, on the VM.** From Cloud Shell, in the clone of the repository (section 1):

```bash
vmrun --scripts @deploy/restore-test.sh
```

`deploy/restore-test.sh` fetches the newest backup that `backup.sh` recorded in `/data/backup-state/sent`, whatever its container, with the VM's identity: no role to grant. It checks the file's SHA-256 against that record, so a file planted in the account by someone else is never what gets restored. It restores it into a throwaway MySQL container with no network, then compares it with the live database: the same tables, and each one's row count. It takes a minute or two and leaves nothing behind.
- **Passed:** the last line is `RESTORE_OK <container>/<year>/<month>/<file>`.
- **Failed:** a `FAILED: …` line says why. Look into it before the next backup is the only one left. Right after this check was introduced, the record is empty: run `vmrun --scripts "/opt/platform/backup.sh now"` once first.
- **"WARNING: in the backup account but not sent by backup.sh"**: a database file that the record does not know, newer than its first line. Nothing on the platform writes one: treat it as an incident (who could use the VM's identity?), and never restore that file.
- **"fewer rows live than in the backup"** is only reported: rows may have been deleted on purpose since, by the purge of uploads never sent, for one.
- **"created since the backup"** is only reported too: a table that a migration added after the backup was taken (its creation date is later than the time in the file's name). A table missing from the backup but older than it is a failure.

It checks the database only. The documents have their own account (section 7), and the `.env` is not in the backups (section 5).

**A copy on the office PC**, to search the data outside production (section 11). Grant yourself read access first ("Reading the backups" above). It needs Windows PowerShell 5.1, Docker Desktop and 7-Zip. Download the last `db-…` file of `daily`, then:

```powershell
& "C:\Program Files\7-Zip\7z.exe" e db.sql.gz                 # gives db.sql
docker run -d --name restore -e MYSQL_ROOT_PASSWORD=test mysql:8.4
docker cp db.sql restore:/db.sql                               # PowerShell 5.1 has no < redirection
docker exec restore sh -c "mysql -uroot -ptest < /db.sql"      # once "docker logs restore" shows "ready for connections" on port 3306
docker exec restore mysql -uroot -ptest -e "SELECT COUNT(*) FROM platform.requests; SELECT COUNT(*) FROM platform.documents"
docker rm -f restore                                           # then delete db.sql and db.sql.gz
```

**Restoring onto the VM (disaster recovery). This outline has not been rehearsed yet. Rehearse it before relying on it.**

1. Get a VM with one deployment done, so that MySQL runs with its accounts. Ansible mounts the data disk and writes the settings of `ansible/group_vars/all.yml` into the `.env`, `KEY_VAULT`, `FILES_STORAGE_ACCOUNT` and `BACKUP_STORAGE_ACCOUNT` included. On a new data disk, `deploy.sh` makes new passwords and, with `KEY_VAULT`, takes `MFA_ENCRYPTION_KEY` back from the vault instead of making a new one; the Graph secret comes from the vault too.
2. Stop the application: `vmrun --scripts "cd /opt/platform && docker compose stop web api"`.
3. Fetch the backup onto the VM, which may read the backups with its identity. Name the file to fetch on the last line (the last `db-…` of `daily`). Choose only a file that `backup.sh` sent: the backup account also takes new files from the VM's identity, which the `api` container reaches, so a file planted there could hold anything, an administrator account included, and it is restored as MySQL's root.
   - **The data disk was kept:** take a file listed in `/data/backup-state/sent`, and after step 3 check that `sha256sum /data/restore/<file>` gives the SHA-256 written next to it. `restore-test.sh` does both by itself.
   - **A new data disk:** there is no record. Take a file from before the incident, and check in the portal that its creation time (storage account › Containers › the file › Properties, `Creation-Time`) matches the date in its name: a file added later by someone else shows a later creation time.
   ```bash
   vmrun --scripts 'set -e; cd /opt/platform && set -a && . ./.env && set +a; mkdir -p /data/restore
   AUTH=$(mktemp); trap "rm -f $AUTH" EXIT   # the token in a file only root reads, never on a command line
   TOKEN=$(curl -fsS -H Metadata:true "http://169.254.169.254/metadata/identity/oauth2/token?api-version=2018-02-01&resource=https%3A%2F%2Fstorage.azure.com%2F" | python3 -c "import json, sys; print(json.load(sys.stdin)[\"access_token\"])")
   printf "Authorization: Bearer %s\n" "$TOKEN" > "$AUTH"
   get() { curl -fsS -H @"$AUTH" -H "x-ms-version: 2023-11-03" -o "/data/restore/${2##*/}" "https://$BACKUP_STORAGE_ACCOUNT.blob.core.windows.net/$1/$2"; echo "fetched $1/$2"; }
   get daily 2026/11/db-2026-11-25-1800.sql.gz'
   ```
   To see what a container holds, replace the last line with `curl -fsS -H @"$AUTH" -H "x-ms-version: 2023-11-03" "https://$BACKUP_STORAGE_ACCOUNT.blob.core.windows.net/daily?restype=container&comp=list&prefix=2026/11/" | grep -o "<Name>[^<]*"`.
4. Restore the database as MySQL's root, naming the file fetched. The dump recreates the tables of `platform` and `platform_audit`. The root password is the one the mysql container holds in its environment:
   ```bash
   vmrun --scripts 'set -e; cd /opt/platform
   gunzip -c /data/restore/db-2026-11-25-1800.sql.gz | docker compose exec -T mysql sh -c "MYSQL_PWD=\$MYSQL_ROOT_PASSWORD exec mysql -uroot"; echo restored'
   ```
5. The documents need nothing more: they are in their own storage account (section 7), which a new VM reaches with the same identity, once `FILES_STORAGE_ACCOUNT` is set (step 1).
6. Run a deployment (Actions › Run workflow). It applies the accounts and any pending migrations, starts the application and checks its health.
7. The authenticators keep working: the `.env` came back with the data disk, or its `MFA_ENCRYPTION_KEY` from the vault (step 1; the deployment's output says `taken back from Key Vault`). Only without the vault's copy is the key new, and every account goes through activation again: the first administrator uses `invite-admin` (section 6), and administrators send the others new links from the accounts screen.
8. Delete `/data/restore`.

To restore over a data disk that is still in use (data damaged by mistake), take a backup first (`backup.sh now`). The restore replaces the current data.

## 9. E-mails through Microsoft Graph

The platform's e-mails (activation, forgotten password, notifications, publications) and Netdata's alerts all leave from one mailbox, `MAIL_FROM` (e.g. `noreply@example.com`), through Microsoft Graph, with the platform's app registration. The application may send from that mailbox only. The right is given in Exchange Online (RBAC for Applications), **never** through a `Mail.Send` permission consented in Entra, which would let it send as any mailbox of the tenant. A leaked secret therefore cannot send as anyone else.

Until this is configured, nothing is sent from the VM, and the administrator still sees the activation link on screen. On a PC without this configuration, the e-mails are written in the API's console.

**Setup, once (Microsoft 365 administrator):**

1. **Entra** (Azure portal, App registrations, New registration): name `Overlook – envoi de mails`, Single tenant, no redirect URI.
   - In API permissions, remove `User.Read`: the application has **no** permission.
   - In Certificates & secrets, create a client secret (24 months at most) and copy its value, which is shown only once.
   - Note the Application (client) ID and the Directory (tenant) ID, then the application's Object ID in Enterprise applications.
2. **Exchange Online** (PowerShell; `Install-Module ExchangeOnlineManagement` the first time):
   ```powershell
   Connect-ExchangeOnline
   New-ServicePrincipal -AppId <client id> -ObjectId <object id of the enterprise application> -DisplayName "Overlook – envoi de mails"
   New-ManagementScope -Name "Overlook - info" -RecipientRestrictionFilter "PrimarySmtpAddress -eq 'noreply@example.com'"
   New-ManagementRoleAssignment -App <client id> -Role "Application Mail.Send" -CustomResourceScope "Overlook - info"
   Test-ServicePrincipalAuthorization -Identity <client id> -Resource noreply@example.com    # InScope: True
   Test-ServicePrincipalAuthorization -Identity <client id> -Resource <another mailbox>           # InScope: False
   ```
   The right can take up to two hours to apply.
3. **The three settings that are not secret**, `GRAPH_TENANT_ID`, `GRAPH_CLIENT_ID` (the ids noted at step 1) and `MAIL_FROM` (`noreply@example.com`), in `ansible/group_vars/all.yml` (section 5, "Changing a setting"). Then **the secret, in the Key Vault** ("Setting the secret in the vault" below), and a deployment, which writes it into `.env`.
4. **Check.** When it starts, the API logs `E-mails sent through Microsoft Graph, from info@…`:
   ```bash
   vmrun --scripts "cd /opt/platform && docker compose logs api 2>&1 | grep -E 'E-mails|Graph' | tail -5"
   ```
   Then use « Mot de passe oublié » on your own account: the e-mail must arrive. A refusal shows in the same logs, with Microsoft's code:
   - `403 ErrorAccessDenied`: the Exchange right is missing, or the mailbox is outside the scope;
   - `AADSTS7000215`: wrong secret;
   - `AADSTS7000222`: expired secret.

**The secret expires** (after 24 months at most). Create a new one in Entra before it does (Certificates & secrets › New client secret), set it in the vault, then run a deployment. Otherwise the e-mails, and Netdata's alerts, stop. Delete the old secret in Entra once the e-mails go out with the new one (step 4).

**Setting the secret in the vault.** Nobody may write in it but the VM, so an Owner of the subscription first grants themselves the right, from Cloud Shell, for the time needed. Azure takes up to 10 minutes to apply it:

```bash
az account set --subscription overlook-prod
SCOPE=$(az keyvault show -n kv-overlook-prod --query id -o tsv)
ME=$(az ad signed-in-user show --query id -o tsv)
az role assignment create --assignee-object-id "$ME" --assignee-principal-type User --role "Key Vault Secrets Officer" --scope "$SCOPE"
```

1. From the office, whose addresses the vault accepts (Cloud Shell's are not): portal › Key vaults › `kv-overlook-prod` › Objects › Secrets › `graph-client-secret` › New Version. Paste the secret's value (the "Value" column in Entra, shown once) and create. The first time, if the secret is not there yet: + Generate/Import, name `graph-client-secret`.
2. Run a deployment (Actions › Build and deploy › Run workflow, on `main`). Its output shows `GRAPH_CLIENT_SECRET taken from Key Vault`.
3. Remove your access, in the same Cloud Shell session. The command of section 6, "Who holds which Azure role", shows that it is gone:
   ```bash
   az role assignment delete --assignee "$ME" --role "Key Vault Secrets Officer" --scope "$SCOPE"
   ```

The value is pasted into a form of the portal, never typed in a command line, and Azure records who set each version.

## 10. Supervision (Netdata)

The `netdata` container watches the VM and each container: CPU, memory, disks, network, the age of the last backup, and the requests Caddy receives (count, status codes, durations). Its settings are in `deploy/netdata`, copied by each deployment. Netdata Cloud is not used, and no telemetry is sent (`DO_NOT_TRACK`).

**The dashboard** is at `https://overlook-prod.francecentral.cloudapp.azure.com/monitor/`, from the office only: Caddy checks the office's IPs, then asks for a password. The user is `admin`. The deployment generates the password on the VM, and Caddy keeps only its hash. To read it:

```bash
vmrun --scripts "grep ^MONITOR_PASSWORD= /opt/platform/.env | cut -d= -f2"
```

**Alerts** go out by e-mail, through Microsoft Graph with the platform's application, so section 9 must be set up. Netdata's own alerts (disk more than 80 % full, memory, CPU…) come with two alerts of the platform's (`deploy/netdata/health-overlook.conf`):
- **`overlook_backup_too_old`**: critical when no complete backup has reached Azure for more than 74 hours (`/data/backup-sent` has not changed, section 8). That allows one backup a day on weekdays and a VM off at the weekend. Lower it to 7 hours when the backups run every 6 hours.
- **`overlook_site_down`**: critical when the site no longer answers on a running VM. Every 5 minutes, Netdata calls `/api/health` through Caddy's internal listener (`deploy/netdata/httpcheck.conf`): Caddy, the API and MySQL must all answer. The alert comes once every check of the last 10 minutes failed, so after two in a row, and is cleared, with an e-mail, at the next success. Netdata's own alerts on that check (`httpcheck_web_service_*`), which go off at the first failure, are turned off (`netdata.conf`).
- **No "container stopped" alert:** without `docker.sock`, Netdata cannot raise one. Docker restarts a container that crashes (`restart: unless-stopped`), but not one that only reports itself unhealthy; `overlook_site_down` catches it when it is the API.

**A VM down: Azure's e-mail.** Netdata lives on the VM and its e-mails leave from it: a VM down sends nothing itself. Azure watches the VM's availability metric (`infra/monitoring.tf`) and writes to `alert_email` (`infra/variables.tf`, it@ like Netdata) when the VM has been unavailable for 5 minutes (a crash, a restart that does not come back, a shutdown from inside), then once it is back. A VM stopped from Azure, such as the evening shutdown, sends no availability data at all: that raises no alert.
- **The morning start would raise a false one.** For its first minutes the VM reports itself unavailable, with no data before them (it was stopped): the alert went off at 09:34 on 2026-12-02 and cleared at 09:37. An alert processing rule, `apr-overlook-prod-vm-start` (`infra/monitoring.tf`), holds its e-mails, « Resolved » included, from `auto_start_time` to 30 minutes later, Monday to Friday. The alert itself still shows in the portal (Monitor › Alerts). A start by hand at another time gives the same pair of e-mails, a few minutes apart: no need to act. The rule goes with the schedule (`auto_shutdown_enabled = false`).
- **A new address must be confirmed** before Azure sends it anything, test included: Azure e-mails it a one-time code, to enter within 30 minutes of saving the action group (after an `apply.sh` that changes `alert_email`, or recreates `ag-overlook-prod-it`). Expired: portal › Monitor › Alerts › Action groups › `ag-overlook-prod-it` › Resend, on its line. It is confirmed when « Email verification » reads Verified. A confirmed address stays so for every action group of the tenant. Terraform does not see this state.
- **To test the e-mail:** the same page › Test.

**Not watched yet:** a system frozen inside a running VM (Azure's metric stays at "available", and Netdata freezes with it), and the site as seen from the Internet (TLS, NSG). That is the Azure Monitor availability test on `/api/health` from outside, planned for when the platform is used for real (REQUIREMENTS.md §8, "Known limit").

1. **Recipients:** `NETDATA_ALERT_TO` in `ansible/group_vars/all.yml` (section 5, "Changing a setting"), one or more addresses separated by commas.
2. **A test e-mail**, one per level (warning, critical, cleared):
   ```bash
   vmrun --scripts "cd /opt/platform && docker compose exec -T -u netdata netdata /usr/libexec/netdata/plugins.d/alarm-notify.sh test 2>&1 | tail -20"
   ```
   If the test arrives but a real alert does not, Netdata is not passing its environment to the sender. The fix, not built yet, is to pass the settings through a file.

**The settings Netdata actually loaded.** Netdata silently ignores a value it does not understand, for example one followed by a comment on the same line. From the office, `/monitor/netdata.conf` shows them. From Cloud Shell:

```bash
vmrun --scripts "cd /opt/platform && docker compose exec -T netdata curl -s http://localhost:19999/netdata.conf | grep -nE '^\[(db|ml)\]|update every|^[[:space:]]+enabled' | head -20"
```

You should see `update every = 15s` under `[db]` and `enabled = no` under `[ml]`, with no `#| >>>` line just above either.

**Caddy's statistics.** Caddy counts its requests (the global `metrics` option) and serves the counts on an internal listener, `http://:2020/metrics`. That listener is never published, so it cannot be reached from the Internet. Netdata reads it over the `monitor` network (`deploy/netdata/prometheus.conf`), never through Caddy's admin API, which could change the configuration.

**Caddy's access logs** have one JSON line per request on Caddy's output. Caddy already hides the `Cookie` and `Authorization` headers, and the `token` parameter of activation and reset links is replaced with `REDACTED`:

```bash
vmrun --scripts "cd /opt/platform && docker compose logs --since 1h caddy 2>&1 | grep '\"request\"' | tail -50"
```

**Retention:**
- **Metrics.** Netdata keeps its default retention, which `netdata.conf` does not change: three tiers, about 14 days of detailed values, 3 months and 2 years of aggregates, 1 GB each at most. Netdata deletes the oldest data itself. It collects every 15 seconds, with anomaly detection off. The history lives in Docker volumes on the OS disk, so it is lost when the VM is rebuilt.
- **Logs.** Every container's logs, Caddy's requests included, go to the VM's journal: 7 days at most, 1 GB at most (`ansible/roles/base/files/journald.conf`, section 2).

**Per-container metrics** show under the container's id, not its name (no `docker.sock`). To match ids to names:

```bash
vmrun --scripts "docker ps --format '{{.ID}}  {{.Names}}'"
```

**A missing metric** (the network of each container, for one): Netdata runs without the `SYS_ADMIN` capability and `apparmor:unconfined` that its documentation uses, on purpose (REQUIREMENTS.md §8, "Accepted risk: Netdata"). Add them in `deploy/docker-compose.yml` only if the metric is needed: each one is an extra accepted risk.

## 11. Incidents in production

Nobody has standing access to the production database, and that is intended. Data changes only through the application, or through a migration reviewed in a pull request and applied by the deployment. When something goes wrong, work in this order: **read**, then **fix with a migration**, and only in an emergency, **break glass**.

### Read, without changing anything

- **On a copy: the safest way.** Restore the last backup on an office PC ("A copy on the office PC", section 8), then search the copy, with MySQL Workbench if needed. For an up-to-date copy, run `vmrun --scripts "/opt/platform/backup.sh now"`, then download the new file from `six-hourly`. This works only once the backups are set up (section 8).
- **In production, read-only.** Use the MySQL account `backup`, which reads everything and writes nothing. Its password stays on the VM, and goes to `mysql` on stdin, never on a command line (Netdata sees the VM's processes):
  ```bash
  vmrun --scripts 'cd /opt/platform && set -a && . ./.env && printf "%s\n" "$DB_BACKUP_PASSWORD" | docker compose exec -T mysql sh -c "read -r MYSQL_PWD && export MYSQL_PWD && exec mysql -ubackup -t -e \"SELECT id, status, updated_at FROM platform.requests ORDER BY id DESC LIMIT 10\""'
  ```
  Select only what you need (ids, statuses, dates). Leave out names, e-mail addresses and message content: the answer passes through Azure and shows in Cloud Shell. For a query with text in single quotes, use a script file as in "Break glass" below.

### Fix with a migration: the normal way

A data fix is a migration like any other: a file `apps/api/migrations/NNN_fix_<what>.sql`, reviewed in a pull request and applied by the deployment. It stays in Git, and the pull request explains the problem and the fix.

- Target the rows precisely (`WHERE id = …`), and write the statement so that running it a second time changes nothing.
- Test it on a restored copy first.
- Never touch `platform_audit`, and follow the rules of `apps/api/migrations/README.md`: compatible with the running version, and never edit a file already deployed.

### Break glass: emergencies only

Use this only when a pull request cannot wait, for example when bad data blocks everyone:

1. **Write the script in advance and have a second person review it.** It uses the `app` account, the API's own. That account can change data, but it can neither drop a table nor rewrite the audit trail. For example, `fix.sh` in Cloud Shell:
   ```bash
   cd /opt/platform && set -a && . ./.env && set +a
   # The password first, on stdin (never on a command line), then the SQL
   {
   printf '%s\n' "$DB_APP_PASSWORD"
   cat <<'SQL'
   START TRANSACTION;
   UPDATE requests SET status = 'in_progress' WHERE id = 317 AND status = 'closed';
   SELECT ROW_COUNT() AS rows_changed;
   SELECT id, status FROM requests WHERE id = 317;
   ROLLBACK;   -- trial run: nothing is kept. Replace with COMMIT once the result is checked
   SQL
   } | docker compose exec -T mysql sh -c 'read -r MYSQL_PWD && export MYSQL_PWD && exec mysql -uapp -t platform'
   ```
2. **Back up just before:** `vmrun --scripts "/opt/platform/backup.sh now"`. This works only once the backups are set up (section 8).
3. **Do a trial run**, which ends with `ROLLBACK`, and check the number of rows changed and the result:
   ```bash
   vmrun --scripts @fix.sh
   ```
4. **Replace `ROLLBACK` with `COMMIT`** and run the same command again.
5. **Keep a record.** A change made by hand does not go through the application, so nothing writes it into the audit trail. Note who, when, what and why. Then open a pull request that adds the script you ran under `deploy/incidents/`, named by date and subject (`2026-11-12-conseil-317.sh`). The folder does not exist yet: create it with the first script.

Never open the MySQL port (3306) to the Internet, and never keep production credentials on a PC.

**A real session on the VM** is almost never needed: Run Command covers most work, and the serial console (section 6) needs no port. If SSH is truly essential, remember that port 22 is closed twice, by the NSG and by `ufw` on the VM. Opening it from one office IP, for the time of the intervention, means opening both. These commands have not been rehearsed yet:

```bash
az network nsg rule create -g rg-overlook-prod --nsg-name nsg-overlook-prod -n temp-ssh --priority 200 \
  --direction Inbound --access Allow --protocol Tcp --source-address-prefixes <office IP> --destination-port-ranges 22
vmrun --scripts "ufw allow from <office IP> to any port 22 proto tcp"
# ssh -i <private key> overlookadmin@overlook-prod.francecentral.cloudapp.azure.com
```

Afterwards, close both:

```bash
vmrun --scripts "ufw delete allow from <office IP> to any port 22 proto tcp"
az network nsg rule delete -g rg-overlook-prod --nsg-name nsg-overlook-prod -n temp-ssh
```

The NSG's rules are written inline in `infra/network.tf`. A rule added by hand therefore shows as a change in the next plan, and `bash infra/apply.sh` removes it. Run the plan to check that nothing is left behind.
