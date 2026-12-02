# Architecture

How the platform runs: the containers and their networks, the path of a request, the firewall layers, HTTPS, the API's main modules, the web's structure and the deployment chain. The day-to-day commands are in [operations.md](operations.md), and the reasons and decisions are in [REQUIREMENTS.md](../REQUIREMENTS.md).

## The VM

The platform runs on one Azure VM in `francecentral`: Ubuntu 24.04, `Standard_E2bs_v5` (2 vCPU, 16 GB), described in `infra/`. Docker Compose runs it from `/opt/platform` (`deploy/docker-compose.yml`, project `overlook`). The OS disk is 32 GB. A separate 32 GB data disk (`datadisk-overlook-prod-v2`, LUN 1), mounted on `/data`, survives a rebuild of the VM:

| Path | Content |
|---|---|
| `/data/mysql` | MySQL's files |
| `/data/files` | `tmp/`: uploads still being checked. The documents themselves are in Azure Blob Storage since 2026-11-25 (below) |
| `/data/caddy` | HTTPS certificates |
| `/data/backups` | The backups of the last 2 days; all of them are in the backup storage account (below) |
| `/data/backup-state` | What the previous backups did |
| `/data/backup-sent` | Changes after every complete backup: Netdata watches it |
| `/data/clamav` | Antivirus signatures |
| `/data/secrets` | `platform.env`, the VM's settings and secrets (`/opt/platform/.env` links to it) |

**Outside the VM**, two storage accounts and a Key Vault, used with the VM's Azure identity, `id-vm-overlook-prod` (`infra/iam.tf`). That identity is a resource of its own: a rebuilt VM gets it back, with its rights. Of the containers, only `api` reaches it (see "Firewall layers").
- **The documents:** container `documents` of `stoverlookprodfiles` (`infra/files.tf`), kept by the API (`storage.ts`). Random names; a deleted file stays recoverable 30 days. Details: [operations.md](operations.md), section 7.
- **The backups of the database:** `stoverlookprodbackup`, in its own resource group `rg-overlook-prod-backup` (`infra/backup.tf`), sent by `backup.sh`. The identity may add and read backups, never delete them. Details: [operations.md](operations.md), section 8.
- **The secrets the VM cannot make again:** the Key Vault `kv-overlook-prod`, in the same resource group (`infra/keyvault.tf`), kept in step by `deploy.sh`: a copy of `MFA_ENCRYPTION_KEY`, and the Graph secret. The identity may only read the secrets: the `api` container reaches it too. Details: [operations.md](operations.md), section 5.

## Containers

| Container | Image | Role | Networks | Writes to |
|---|---|---|---|---|
| `caddy` | `caddy:2.11.9` | HTTPS, routing, office-IP filter, `/brand`, request statistics | edge, app, monitor | `/data/caddy` |
| `web` | `ghcr.io/plouplou37/azure-single-vm-platform-web@<digest>` (built for the commit `<sha>`) | Next.js pages | app | tmpfs only |
| `api` | `ghcr.io/plouplou37/azure-single-vm-platform-api@<digest>` | Express API and its background tasks | app, data, antivirus (fixed address 10.250.0.10) | `/data/files`, Azure Blob Storage |
| `mysql` | `mysql:8.4.13` | Databases `platform` and `platform_audit` | data | `/data/mysql` |
| `clamav` | `clamav/clamav:1.4.7_base` | Antivirus (`clamd`) and its updates (`freshclam`) | antivirus | `/data/clamav` |
| `netdata` | `netdata/netdata:v2.13.0` | Metrics and alerts | monitor | Docker volumes |

- Only `caddy` publishes ports on the VM: 80 and 443.
- A seventh service, `migrate`, never runs on its own: `deploy.sh` starts it once per deployment to apply the database migrations (the api image, on the `data` network only), then removes it.
- The Docker Hub images are pinned to an exact version. A new one comes as a Dependabot pull request ([operations.md](operations.md), section 2).
- Every container runs with `no-new-privileges`: no process gains rights on the way.
- `web` and `api` run with a read-only file system, a tmpfs `/tmp` and every capability dropped. `caddy` keeps only `NET_BIND_SERVICE`.
- `netdata` sees the VM's processes (`pid: host`, `SYS_PTRACE`) and reads `/proc` and `/sys`, but it gets no `docker.sock`.
- Every container restarts on its own (`restart: unless-stopped`).
- Every container logs to the VM's journal (`journald`), kept 7 days (`ansible/roles/base/files/journald.conf`): the logs outlive a container's recreation, not a rebuilt VM.

## Networks

**In and out are not the same thing.**
- **In, from the Internet:** only the ports Docker publishes, 80 and 443, both to `caddy`, behind the NSG. Nothing else on the VM can be reached from outside.
- **Out, to the Internet:** every container on a network that is not `internal` can open connections out, directly. Docker translates its address into the VM's, as a home router does, and the NSG lets all outgoing traffic through. Nothing goes out through Caddy: Caddy handles only what comes in.

```mermaid
flowchart LR
  inet((Internet))
  caddy[caddy]
  web[web]
  api[api]
  mysql[(mysql)]
  clamav[clamav]
  netdata[netdata]
  edge{{edge}}
  app{{"app (internal)"}}
  data{{"data (internal)"}}
  antivirus{{antivirus}}
  monitor{{monitor}}

  inet ==>|"in: 80, 443 only"| caddy
  caddy --- edge
  caddy --- app
  web --- app
  api --- app
  api --- data
  mysql --- data
  api --- antivirus
  clamav --- antivirus
  caddy --- monitor
  netdata --- monitor
  edge -.->|"out: Let's Encrypt"| inet
  antivirus -.->|"out: Graph e-mails and documents (api), signatures (clamav)"| inet
  monitor -.->|"out: alert e-mails (netdata)"| inet
```

| Network | Members | Out to the Internet | Used out by |
|---|---|---|---|
| `edge` | caddy | yes | caddy: Let's Encrypt. It also carries the published ports |
| `app` | caddy, web, api | no (`internal: true`) | |
| `data` | api, mysql | no (`internal: true`) | |
| `antivirus` | api, clamav | yes | api: Microsoft Graph (the e-mails), Azure Storage (the documents); clamav: `freshclam` (signatures). Fixed range 10.250.0.0/24: api at .10, clamav given one above .128 |
| `monitor` | caddy, netdata | yes | netdata: Microsoft Graph (the alert e-mails) |

So `web` and `mysql` have no way out at all: `web` is on `app` only, and `mysql` on `data` only. The images are pulled by the Docker daemon of the VM, not by the containers.

Who talks to whom:

| From | To | Network | For |
|---|---|---|---|
| Internet | caddy :80, :443 | published ports | The site, and Let's Encrypt's checks |
| caddy | web :3000, api :4000 | app | Pages, `/api/*` |
| caddy | netdata :19999 | monitor | `/monitor/` |
| netdata | caddy :2020 | monitor | Caddy's request statistics, and `/api/health` for the site check |
| web | api :4000 | app | Server components (`API_URL=http://api:4000`) |
| api | mysql :3306 | data | The database |
| api | clamav :3310 | antivirus | The antivirus |

**How Docker keeps the containers apart:**
- **Separate bridges.** Each Compose network is its own Linux bridge, with its own subnet. Docker's isolation rules (iptables) drop traffic between two bridges, so a container reaches only the containers that share one of its networks.
- **DNS between neighbours only.** Docker's embedded DNS (127.0.0.11) resolves a service name only for containers on a shared network. From `netdata`, the names `api` and `mysql` do not even resolve.
- **No way out of `app` and `data`.** An `internal: true` network has no route out of the VM and no address translation. `web` and `mysql`, members of such networks only, cannot reach the Internet. `caddy` and `api` go out through another of their networks.
- **No routing through a container.** A container on several networks (`api`, `caddy`) has one interface on each, but it does not forward packets between them. `web` cannot reach `mysql` through `api`, and `netdata` cannot reach `api` through `caddy`.

## The path of a request

A request from the browser passes the NSG (Azure), then reaches Caddy on 443. `deploy/caddy/Caddyfile` handles the site `{$DOMAIN}` as follows:

1. **TLS**, with the certificate Caddy manages (see "HTTPS certificates" below). Plain HTTP on port 80 is redirected to HTTPS.
2. **One JSON log line per request.** The `Cookie` and `Authorization` headers are hidden, and the `token` parameter is replaced with `REDACTED`.
3. **Headers:** HSTS (one year), `nosniff`, `strict-origin-when-cross-origin`, `frame-ancestors 'none'`, and no `Server` header.
4. **`route`**, whose rules run in the order written:
   1. **Office-IP filter (build phase).** Any address other than the office's gets a 403 with a French message. This rule is to be removed when the platform opens to CGPs. Let's Encrypt's checks are answered before it.
   2. **`/monitor`.** From outside the office's IPs, a 403; this check stays after the site opens. `/monitor` is redirected to `/monitor/`. `/monitor/*` asks for a password (user `admin`, checked against the hash of `MONITOR_PASSWORD`), then goes to `netdata:19999` with the prefix removed.
   3. **`/brand/*`.** When the file exists in `/srv/brand` (`deploy/brand/$BRAND`, copied by `deploy.sh`), Caddy serves it. Otherwise the request goes on to the web, which serves its neutral logos (`apps/web/public/brand`).
   4. **`/api/*`** goes to `api:4000`.
   5. **Everything else** goes to `web:3000`.

   For the last two, while a container restarts during a deployment, Caddy holds the request and retries for up to 15 s instead of answering 502.
5. **A second listener**, `http://:2020`, serves Netdata: `/metrics` (enabled by the global `metrics` option), and `/api/health`, passed to `api:4000` for Netdata's site check (through Caddy, so that a Caddy down shows too). It is never published on the VM.

**One origin.** The browser sees a single address for the pages and for `/api/*`. On a PC, `apps/web/next.config.ts` rewrites `/api/*` to the API on `localhost:4000` (in dev only), so cookies behave the same way in both setups.
- **Session cookie.** `__Host-session` is `HttpOnly`, `Secure`, `SameSite=Lax` and `Path=/`, with no `Domain`. It holds a random token, and the database stores only its SHA-256. A session ends after 30 minutes idle, or after 10 hours at most.
- **Page requests only.** The API's first middleware, `pageRequestsOnly` (`apps/api/src/app.ts`), refuses a request whose `Sec-Fetch-Dest` is present and is neither `empty` (fetch, EventSource) nor `document` (links, downloads, the sign-out form), and one whose `Sec-Fetch-Site` is `same-site` (another host of the same site, which `SameSite=Lax` lets through, and under `cloudapp.azure.com` may be anyone's): 403 `bad_destination`, before the session is read. An `<img src="/api/…">` in the HTML of a publication, or in a page of another site, therefore writes nothing in the reader's name, although some GETs write (reading receipts, notifications read, audit rows). A page of the site loaded that way (`<img src="/fonds/12">`) is no way round it: server components pass the visitor's `Sec-Fetch-Dest` and `Sec-Fetch-Site` on to the API (`forwardedHeaders()`, `apps/web/src/shared/api/forward.ts`), which refuses their calls in the same way, and the page renders as for someone signed out.
- **CSRF.** The next middleware, `sameOrigin`, refuses any request other than GET, HEAD and OPTIONS whose `Origin` is not `PUBLIC_URL` (403 `bad_origin`). This comes on top of `SameSite=Lax`.
- **Server components** call the API directly at `API_URL` (`http://api:4000`, over `app`), forwarding the visitor's cookie and Fetch Metadata (`apiGet()`, `apps/web/src/shared/api/server.ts`). They do not go through Caddy. Client components call `/api/*` on the same origin (`api()`, `apps/web/src/shared/api/client.ts`), so through Caddy.
- **The visitor's address.** Caddy replaces any `X-Forwarded-For` a visitor sends with the real address, and the API believes that header from Caddy alone (`TRUSTED_PROXY_HOST=caddy`, `apps/api/src/proxy.ts`: its address looked up by name every 30 s). `web` and `clamav` also reach `api:4000`: whatever they send, they are taken at their own address, for the rate limits and the audit trail.
- **The web holds no token or secret.** The API decides everything from the session cookie.

## Firewall layers

| Layer | Where | What it lets through |
|---|---|---|
| NSG `nsg-overlook-prod` (`infra/network.tf`) | Azure, on the subnet | 443 from `allowed_web_ips` only (build phase); 80 from the Internet; everything else from the Internet denied, port 22 included |
| `ufw` (Ansible, role `base`) | The VM | Incoming traffic denied except 80 and 443 |
| `DOCKER-USER` rules (`ansible/roles/platform/files/imds-guard.sh`) | The VM, for the containers | Everything but Azure's two endpoints inside the VM: the metadata service (169.254.169.254), which hands out the VM's identity, reached by `api` alone at 10.250.0.10; and WireServer (168.63.129.16, ports 80 and 32526), which hands the VM's agent the extensions' settings (Run Command's parameters included), reached by none. Its DNS (port 53) stays open |
| Caddy | Container | Office-IP filter (build phase); `/monitor`: office IPs and a password |
| The API | Container | Sessions, `sameOrigin`, the visibility rule (`access.ts`) |

**Docker bypasses `ufw` for published ports.** Docker writes its own iptables rules for the ports it publishes: an address translation in `PREROUTING`, then the `FORWARD` chain. `ufw`'s rules on `INPUT` never see that traffic, so a published port is reachable whatever `ufw` says. Today only 80 and 443 are published, and `ufw` allows them anyway. But publishing any other port, MySQL's 3306 or Netdata's 19999 for example, would open it to whatever the NSG lets through. Filtering container traffic on the VM itself needs rules in Docker's `DOCKER-USER` chain. There is one today: it keeps the containers away from Azure's metadata service and WireServer. At each boot it is set before Docker starts the containers (`ExecStartPre` in a drop-in of `docker.service`, `docker-imds-guard.conf`, next to it), then again by the `overlook-imds-guard` systemd unit once Docker is up. So for the containers, the NSG is the barrier that counts, and `ufw` protects the VM's own services (`sshd`).

## HTTPS certificates

- **Issuer.** Caddy gets the certificate for `DOMAIN` from Let's Encrypt on its own: the Caddyfile's `issuer acme` names no other CA.
- **HTTP-01 on port 80 only.** The TLS-ALPN check is disabled, because the NSG closes port 443 to unknown addresses and Let's Encrypt checks from addresses it does not publish. Port 80 therefore stays open to the Internet, and Caddy serves nothing there but these checks and the redirect to HTTPS.
- **Storage and renewal.** Certificates are kept in `/data/caddy`, on the data disk, so a rebuilt VM does not ask for new ones. Caddy renews them automatically before they expire, while it runs.

## API modules (`apps/api/src`)

| Module | What it does |
|---|---|
| `index.ts` | Reads the environment and chooses the mailer (Graph or console), the antivirus (ClamAV, EICAR-only on a PC, or refuse everything) and the file storage. Starts the background tasks and the HTTP server, and stops cleanly on SIGTERM |
| `app.ts` | `createApp()`: global middleware in order (`sameOrigin`, `currentUser`, `auditorReadOnly`), `/api/health` (checks MySQL too), the route factories under `/api/*` |
| `access.ts` | The one visibility rule: a user sees a fund's data with a current `range_access` row on its range, and an active fund. Administrators and auditors see everything. Also holds `visibleRequests`, `visiblePublications` and `officialDocumentRights`. Every query on fund data goes through it |
| `audit.ts` | The audit trail: one row per action (`area.verb`, outcome), written in the same transaction as the change. On the VM, in `platform_audit`, where the `app` account may only SELECT and INSERT. CSV export for compliance |
| `events` table | The outbox. A business event is written with the change, in the same transaction. The notification task marks each row with `processed_at`, picking them with `FOR UPDATE SKIP LOCKED` |
| `tasks.ts` | Background tasks in the API process, one run at a time each. Notifications and publication e-mails run right after each change and every 30 s. The hourly task sends reminders on conseils left waiting 5, then 10 business days, and purges uploads never sent after one day. A first pass runs 15 s after start |
| `notifications.ts` | Who is told about each event: the other side, never the author. It writes the bell notifications, signals the open pages, and sends an e-mail holding only a link, at most one per conseil until the person has read it. An account can turn these e-mails off |
| `live.ts`, `routes/stream.ts` | Live updates (Server-Sent Events, `GET /api/stream`). Only a hint goes down the stream ("conseil 8 changed"), and the page then asks the usual routes. Connections are kept in memory, which is right with one API container. At most 10 per user, with a heartbeat every 25 s |
| `files/` | `upload.ts` streams the body to a temporary file (size, SHA-256, first bytes). `formats.ts` holds the accepted formats and their first bytes, 50 MB at most. `scanner.ts` checks EICAR, then ClamAV with `INSTREAM`. `storage.ts` stores files under random names: in Azure Blob Storage on the VM (`FILES_STORAGE_ACCOUNT`), in a folder on a PC |
| `mail.ts`, `graph.ts` | The e-mail templates, which carry links only (the publication e-mail apart, `newsletter.ts`), and sending through Microsoft Graph with retries on 429 and 503 |
| `sessions.ts`, `security/` | Sessions (hashed tokens, 30 min idle, 10 h at most), passwords, TOTP, and encryption of the authenticator secrets with `MFA_ENCRYPTION_KEY` |
| `db.ts`, `migrate.ts`, `cli.ts` | The small `Db` interface (`rows`, `run`, `tx`), the migration runner, and the emergency `invite-admin` command |

## Web (`apps/web/src`): Feature-Sliced Design

The structure follows the sibling app the sibling app. Each layer imports only from the layers **below** it:

```
app/        Next.js routes (thin pages), layouts, styles/globals.css
              (auth): activation, connexion, mot-de-passe-oublie, reinitialisation
              (app):  admin (avis, categories, comptes, journal), compte, conseils, fonds, notifications, publications
views/      composed pages: account, funds, home, notifications, publications, requests
widgets/    large blocks used on several pages: access-map, fund-documents, fund-official-documents, fund-preview,
            navbar, publication-feed, publication-manage, request-inbox, request-list, request-thread
features/   user actions: admin, amend-request, auth, create-request, email-preferences, global-search,
            notification-bell, publication-actions, publication-editor, request-actions, request-reply, send-feedback
entities/   business objects (types, labels, server access): audit, document, fund, notification,
            official-document, organisation, publication, request, user
shared/     no business logic: ui (the UI kit), api (calls to the API), lib (utilities, messages.ts)
```

- **Imports between slices** go through the slice's `index.ts` (`@/entities/fund`, `@/shared/ui`), never through a deep path. Code that works only on the server, such as reading the cookie, is in `server.ts`: `@/entities/user/server`, `@/entities/fund/server`, `@/shared/api/server`.
- **Route groups.** `app/(auth)` and `app/(app)` are route groups, so the parentheses do not appear in the address (`publications/(liste)` is one too). `(auth)` holds the pages before sign-in, with no navbar. `(app)` holds the signed-in pages: its layout calls `getMe()` and redirects to `/connexion`.
- **Error messages.** The API answers `{ error: "<code>" }`, and `shared/lib/messages.ts` turns each code into a French sentence.
- **UI.**
  - The look and components are copied from the sibling app, with tokens in `tailwind.config.ts` and `app/styles/globals.css`.
  - The theme is light only (`data-theme="light"` on `<html>`).
  - **Every screen must work on a phone:** tables become cards below 768 px, forms use one column, and dialogs go full-screen.
  - A status is a pill with a text label, never a colour alone.

## Deployment chain

```
pull request ──> CI: lint, test, web build, deploy/ file checks, Ansible syntax, Terraform fmt/validate
merge on main ─> CI: the same checks ─> images (api, web) tagged with the SHA ─> GHCR, their digests out
               ─> azure/login (OIDC, identity limited to Run Command on the VM)
               ─> Run Command: deploy/configure.sh <sha> apply on the VM, as root
                    Ansible (ansible/ of that commit): the system as it describes it ─> CONFIGURE_OK
               ─> Run Command: deploy/deploy.sh <sha> <digests> on the VM, as root
                    secrets, Key Vault in step ─> not older than the commit running
                    ─> deploy/ files of that commit ─> docker compose pull (by digest)
                    ─> db-roles.sql + migrations ─> new containers ─> health check
                    ─> DEPLOY_OK (other web/api images removed), or back to the previous version
```

- **No SSH, no stored secret.** No SSH port is opened, and no Azure secret is stored in GitHub. The VM keeps no GitHub secret: it pulls the images with the job's own `GITHUB_TOKEN`, which expires with the job.
- **Terraform is separate.** `infra/` is applied by hand (`infra/apply.sh`), never by CI.
- **Details and commands:** [operations.md](operations.md), sections 2 and 3.
