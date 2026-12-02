# Requirements: adviser and dedicated-fund manager platform

This document records why the platform is built the way it is, and the decisions taken. The repository's files say how; each section points to them, and §13 indexes them. Items marked "to confirm" wait for compliance (RCCI) or the DPO.

## 1. Context

Wealth advisers (CGPs) advise the dedicated funds of their clients. The management company operating the platform manages those funds and remains the sole decision maker. For distributor funds the roles are reversed: that company advises, and an external management company manages. These exchanges used to go through e-mail, phone and files; the platform centralises and traces them.

Four constraints shaped every choice:

- One Azure VM is nearly the whole running cost (§10), and the team must understand every building block end to end: the project is also a learning exercise.
- Nothing outside opens a connection to the VM except on ports 80 and 443: no SSH, deployment through Azure Run Command (§9).
- The data must survive the loss of the VM: backups in an immutable Azure storage account of their own (§7).
- The initial proposal (Terraform, Azure, separate front and back ends, Docker, Kafka and Spark, SQL plus NoSQL) is kept in spirit and simplified: MySQL only (D13), no Kafka or Spark in V1 (D10), no SSH for CI/CD.

> **An environment.** The code and the rules name no company (D25); everything specific to an environment is set in a few places, shown here with this repository's example values.
> - Management company operating the platform: `COMPANY_NAME`, `BRAND` (its logos in `deploy/brand/<BRAND>/`; `example` here), in `ansible/group_vars/all.yml`.
> - E-mail: one mailbox (`MAIL_FROM`), through an app registration of the company's Entra tenant (`docs/operations.md`, section 9).
> - The office: its public IPs, listed twice, in `allowed_web_ips` (`infra/variables.tf`) and `(office_ips)` (`deploy/caddy/Caddyfile`).
> - Azure: subscription `overlook-prod`, resource group `rg-overlook-prod`, VM `vm-overlook-prod` in France Central, address `overlook-prod.francecentral.cloudapp.azure.com` (no own domain yet). Terraform state: `rg-tfstate` / `stoverlooktfstate01`.
> - GitHub: images `ghcr.io/<owner>/<repository>-web` and `-api`, the repository allowed to deploy in `github_repository` (`infra/variables.tf`).
> - Development database: a MySQL schema `overlook_dev` (D15).

**Glossary.** The screens are in French; this document and the code use the English terms.

| French (screens) | English (here and in the code) | Note |
| --- | --- | --- |
| conseil | request (`requests`) | One conversation about one or more funds of one range |
| gamme; suivre une gamme | range (`fund_ranges`); follow a range (`range_access`) | The unit of access (D17): following opens every fund of the range |
| côté gestion / côté conseil | manager side / adviser side | Given by the organisation's link to the range |
| conseiller, CGP | adviser (never "advisor"), wealth adviser | |
| gérant principal | lead manager (`is_lead`) | Two at most per range |
| « Clôture à valider » | closing | Closure proposed, waiting for the adviser side |
| « Bilan / conclusion » | the outcome reason (`outcome_reason`) | Written with the outcome |
| « Peut publier » | can publish (`can_publish`) | A permission, not an account type |
| Administrateur, Auditeur, Utilisateur | administrator, auditor, user | The three account types; compliance (RCCI) holds auditor accounts |
| le bureau | the office | The operating company's network |

## 2. Scope and users

**Goals.** Trace every request end to end (who, what, when, why); document the independence of the manager's decision; centralise exchanges and documents, large ones included; publish the management company's information to signed-in users; give compliance a complete, exportable audit trail.

| Population | Account | Connects from |
| --- | --- | --- |
| CGPs, several firms | User, adviser side | Internet, anywhere (the office only during the build phase) |
| Managers of the operating company | User, manager side (adviser side on distributor funds) | The office |
| External management companies (distributor funds) | User, manager side | Internet |
| Administrators | Administrator | The office |
| Compliance (RCCI) | Auditor | The office |

Sizing: 50 concurrent users at peak, during business hours. The number of accounts, organisations and funds, and the yearly document volume, are still to confirm (§11).

**In V1:** password plus authenticator for every account; reference data (ranges, funds, share classes, contacts, organisations, who follows which range); requests in both advice directions, with thread, attachments, versions, closure and outcome; notifications in the app (live) and by e-mail; each fund's official documents; publications and newsletter; search; audit trail with CSV export.

**Out of V1:** market data, positions and valuations; a native mobile app (every screen works on a phone); electronic signature; instant messaging (each request's thread is enough).

## 3. Functional principles

Who does what in detail: `docs/roles-and-rights.md`. The request lifecycle in detail: `docs/requests.md`. This section keeps the principles.

**Two advice directions.** Nothing hard-codes "CGP" or the operating company. The link between an organisation and a range says whether its people are on the adviser side or the manager side, and the flow is the same in both directions. The same organisation can manage one range and advise another.

**Access: the range is the unit (D9, D17).** One rule, in `apps/api/src/access.ts`, read by every query on fund data.

- Funds are grouped in ranges (`fund_ranges`); a fund belongs to one range (`funds.range_id`).
- An administrator links an organisation to a range (`range_organisations`): manager side (one only, a management company) or adviser side (one or more, any type).
- An administrator then ticks who, among that organisation's members, follows the range: a `range_access` row with the link's side. Following a range opens all its funds, including those added later. At most two lead managers per range, among those following it on the manager side.
- A user sees a fund's data (requests, documents, publications aimed at the fund) when they hold a current `range_access` row on its range and the fund is active. Administrators and auditors see everything. Tests check that an ID typed in the URL opens nothing.
- **Compliance consequence:** a single fund of a range cannot be opened to someone. A fund that needs isolation (one client, need-to-know) needs its own range. Migration 057 made each existing fund its own range, so no access widened; grouping funds is an administrator's explicit act.
- Nothing is deleted. Stopping following ends the row (`ends_on`), unlinking an organisation ends its people's rows, so the platform can tell who could see a range on a given day. `range_access` keeps `starts_on`, `ends_on` and `level` for that history, although the screens offer no dates and no levels. `fund_access` and `fund_organisations`, the per-fund tables from before the ranges, were dropped by migrations 066 and 067, once 057 had copied them, history included.
- An item the user may not see gets the same 404 as a missing one, and the attempt is recorded in the audit trail.

**Account types (D18).** Three, exclusive, chosen at creation:

| Type | Organisation | Sees | Can |
| --- | --- | --- | --- |
| User | Always one | The funds of the ranges they follow | Act on them, from their side: adviser (write requests) or manager (handle them, deposit official documents) |
| Administrator | None | Everything | Run the platform: organisations, accounts, ranges, funds, links, who follows each range, lead managers. Acts in no fund: no request, no upload |
| Auditor | None | Everything | Nothing: the API refuses every change, and every page an auditor reads is recorded |

"Can publish" is a permission an administrator grants, never to themselves. Only administrators manage accounts and access: the former « Responsable de l'organisation » no longer exists (`users.org_admin` is no longer read). Deactivating an account or its organisation closes its sessions; nothing is deleted.

**Requests (D19, D20).**
- One kind of request (`type = investment_advice`; the former « questions » stay as they were). It is about one or more funds of one range, seen by whoever sees one of them. It belongs to its funds, not to its author, so a colleague can take over.
- An adviser of the range writes it: a required subject, an optional message, an urgency (normal or high), optional free lines (instrument as typed, buy or sell, amount as typed) and attachments. There is no desired date any more. A draft is its author's alone; once sent it gets a reference `CON-YYYY-NNNNN`.
- The status follows the thread, and nobody sets it by hand (`statusAfterMessage` in `apps/api/src/requests.ts`): a manager who takes it puts it in progress, a manager's reply hands it to the adviser, the adviser's reply hands it back.
- Until the closure is proposed, either side may amend the content: each amendment is a new version with its reason, nobody has to accept it, and the closure refers to the last one.
- The manager side proposes the closure, from any open status, with an outcome (followed, partly followed, not followed, abandoned; `answered` exists only on former questions) and a conclusion. The adviser side validates it (closed) or contests it with a reason (back in progress, outcome cleared). Only an administrator reopens a closed request, with a reason. This documents the independence of the decision: the adviser confirms the request is over, and the decision stays the manager's. Each closure is kept for good, with its conclusion, its decision and its reasons (`request_closures`).

```mermaid
stateDiagram-v2
    direction LR
    draft --> new: adviser sends
    new --> in_progress: manager takes it
    new --> waiting_adviser: manager replies
    in_progress --> waiting_adviser: manager replies
    waiting_adviser --> in_progress: adviser replies
    in_progress --> closing: manager proposes the closure
    closing --> closed: adviser validates
    closing --> in_progress: adviser contests
    closed --> in_progress: administrator reopens
```

**Notifications (D21).** Each step notifies the other side of the range (everyone following it on that side; a reopening, both sides), never its author. A request without activity for 5, then 10 business days (French public holidays excluded) gets a reminder, sent to the side expected to act. In the app, a bell with an unread count, updated live. By e-mail, through Microsoft Graph: a link only, never the subject, content or documents, and at most one e-mail per request until the person has been back to it. Anyone can turn these e-mails off on their account page; the bell stays, and the account e-mails (activation, reset) always go.

**Publications.** Information the managers send one way to the people they target, like a company page everyone follows by default: no subscription, no comments (to react, an adviser opens a request).

- Target: everyone following a fund, one organisation, or some ranges (a publisher targets only the ranges they manage). A range is chosen whole and stored as all its funds (`publication_funds`): access is given by range, so one fund of a range already reaches everyone following it (decided on 2026-12-02; the form offered funds before). Only accounts with "can publish" write them, administrators included, with no second validation: the author previews exactly what readers will see.
- A published one never changes: a correction is a new publication linked to it (`corrects_id`), written by its author only, for the same target, as long as they still manage its funds; an administrator withdraws it. A withdrawal, with a reason, hides it from readers but not from its author, administrators, auditors or the audit trail. Readings are recorded: administrators and auditors see them, and so does the author while they still manage the funds it targets.
- Written like a post on a social network, for people who know nothing of HTML (decided on 2026-12-02): a title, a text (10,000 characters, its web addresses made into links), photos shown in it (JPG, PNG; brought down to 2,000 pixels and about 1.5 MB in the browser before they are sent), other documents listed below it, who it is for, a type (« Note ponctuelle » unless chosen), the e-mail or not. In the feed, its first photo is the top of its card. The text is shown as text, never read as HTML.
- The newsletter e-mail (title, the start of the text, link) is the only e-mail with content.
- The HTML content of the publications written before is still shown, in a sandboxed frame with its own Content-Security-Policy, never as a page of the site; the form no longer offers it. Its images must be embedded in the `.html` file itself (`data:`): the frame fetches nothing from an address, neither the platform's own pages (which would be called with each reader's session) nor another site (which would learn who reads what and when) (decided on 2026-12-01, after the security audit).

**Official documents.** Each fund's prospectus, KID, reportings and so on, filed in categories (common ones by administrators, a fund's own by its lead managers; « Autres » when none is chosen, never guessed). The managers following the fund deposit, replace and archive them; replacing archives the old version; nothing is deleted; archived ones are for managers, administrators and auditors.

**Search.** The top-bar box searches funds (name, share class name, ISIN, Bloomberg ticker), requests (subject, reference), official documents and publications, through the same access rule: five of each kind, case and accents ignored.

**Feedback.** « Donner mon avis », in the navigation bar of every page, sends the team a free text (an idea, something missing, a bug) with the address of the page it was written on (`feedback`, migration 068). Every account sends one, auditors apart. The administrators read them in Administration › Avis des utilisateurs and mark each one handled, or reopen it; the auditors read them. No category to choose and none guessed: the text says it. No e-mail to the team for now: the list is the inbox. Added on 2026-12-01, to learn what the first users need.

## 4. Architecture

Eleven building blocks, each one the team can explain (D2):

| Building block | Role |
| --- | --- |
| Terraform | Creates the network, NSG, public IP, VM, disks, the storage accounts of the documents and of the backups, the Key Vault, the VM schedule, and the Azure identities with every role they hold (`infra/`) |
| Ubuntu 24.04 LTS VM | The only machine: Standard_E2bs_v5, 2 vCPU, 16 GB (D22) |
| Docker Compose | Six containers: caddy, web, api, mysql, clamav, netdata, on five networks |
| Caddy | Reverse proxy: automatic HTTPS, routing, office-only addresses, security headers |
| Next.js | The screens; holds no token or secret |
| Node.js 24 + Express (TypeScript) | The API: every permission, requests, documents, notifications |
| MySQL 8.4 + `mysql2` | The data, in hand-written, parameterised SQL |
| Own sign-in | Password + authenticator app (TOTP) + recovery codes, in the API (D3) |
| GitHub Actions + GHCR | Checks, images, deployment through Run Command |
| Netdata | Monitoring of the VM and the containers, alerts by e-mail (D11) |
| ClamAV | Scans every uploaded file before it is kept (D22) |

Request flow, API wiring and the web's layers: `docs/architecture.md`. In the three views below, dashed arrows are calls the VM makes; nothing outside opens a connection to it except on 80 and 443.

**View 1. Who talks to the platform**

```mermaid
flowchart TB
    users["CGPs and managers<br/>browser"]
    office["The office<br/>dashboards, copies of backups"]
    gha["GitHub Actions<br/>checks, images, deploys"]
    le["Let's Encrypt"]
    subgraph az["Azure · France Central"]
        run["Run Command<br/>Azure API, no open port"]
        auto["Automation + auto-shutdown<br/>on 09:30, off 18:30, weekdays"]
        vm["Platform VM"]
        files["Documents storage<br/>soft delete 30 days"]
        bk["Backup storage<br/>immutable, own resource group"]
        kv["Key Vault<br/>MFA key copy, Graph secret"]
    end
    ghcr["GitHub · GHCR images, deploy/ files"]
    m365["Microsoft 365 · Graph"]
    av["ClamAV signature mirror"]
    users -->|"HTTPS 443 (office IPs only in the build phase)"| vm
    office -->|"HTTPS 443"| vm
    le -->|"HTTP 80, certificate checks"| vm
    gha -->|"OIDC"| run
    run -->|"Ansible, deploy.sh"| vm
    auto --> vm
    vm -.->|"documents, the VM's identity"| files
    vm -.->|"backups, the VM's identity"| bk
    vm -.->|"secrets, at each deployment"| kv
    office -->|"downloads, Entra account, for the time needed"| bk
    gha -->|"push images"| ghcr
    vm -.->|"images, the commit's ansible/ and deploy/ files"| ghcr
    vm -.->|"e-mails, alerts"| m365
    vm -.->|"daily signatures"| av
```

**View 2. The Azure network, from the Internet to the VM**

```mermaid
flowchart TB
    internet["Internet"]
    subgraph rg["Resource group · Terraform"]
        pip["Static public IP<br/>Azure label …cloudapp.azure.com"]
        nsg["NSG on the subnet<br/>443: allowed_web_ips · 80: Internet<br/>rest from the Internet denied, 22 included"]
        subgraph vmbox["VM · Ubuntu · Docker Compose"]
            ufw["ufw: 80, 443 from anywhere, rest denied<br/>bypassed by Docker's published ports"]
            caddy["caddy · the only published ports"]
        end
        run["Run Command · GitHub identity<br/>custom role on the VM only"]
        disks[("OS disk E4 32 GiB, disposable<br/>data disk E4 32 GiB on /data, prevent_destroy")]
    end
    internet -->|"80, 443"| pip --> nsg -->|"80, 443"| caddy
    run -->|"Azure agent"| vmbox
    disks --- vmbox
```

The NSG, outside the VM, is the real barrier: Docker writes its own rules, so ufw does not filter the ports Caddy publishes (§8). The Terraform state sits outside this group, in a storage account created by hand (§9).

**View 3. Inside the VM: containers and Docker networks**

```mermaid
flowchart TB
    caddy["caddy · 80, 443<br/>networks edge + app + monitor"]
    subgraph app["app · internal, no Internet"]
        web["web · Next.js<br/>read-only"]
        api["api · Express<br/>also on data and antivirus"]
    end
    subgraph data["data · internal, no Internet"]
        db[("mysql")]
    end
    subgraph antivirus["antivirus"]
        clamav["clamav · clamd :3310"]
    end
    subgraph monitor["monitor"]
        netdata["netdata · :19999"]
    end
    cron["backup.sh · cron, weekdays 18:00 Paris"]
    disk[("/data: mysql, files, caddy, backups, clamav, secrets")]
    out["Internet"]
    caddy -->|"/"| web
    caddy -->|"/api"| api
    caddy -->|"/monitor/, office only"| netdata
    netdata -->|":2020 statistics"| caddy
    web -->|"visitor's cookie"| api
    api -->|"SQL, account app"| db
    api -->|"every upload"| clamav
    caddy -.->|"Let's Encrypt, via edge"| out
    clamav -.->|"freshclam"| out
    netdata -.->|"alerts via Graph"| out
    api -.->|"e-mails via Graph, documents in Azure Storage, via antivirus"| out
    db & api --> disk
    cron -->|"mysqldump, gzip"| disk
    cron -.->|"sent with the VM's identity"| out
```

A container reaches only the containers it shares a network with. The backups leave the VM through its own Azure identity, never through Caddy (§7).

## 5. Sign-in, sessions and e-mail

**Why our own sign-in (D3).** Accounts live in MySQL and the API handles sign-in: no outside identity provider (Entra External ID was considered and dropped), so no extra service, cost or dependency. Every account uses a password and a code from any TOTP authenticator app; 10 single-use recovery codes replace the phone. There is no self sign-up.

- **Creating an account.** An administrator enters the address, name and type. The API creates the account without credentials and an activation link (72 hours, single use), e-mailed and also shown to the administrator. The person chooses a password, scans the QR code and confirms with a first code; the recovery codes are shown once. The first administrator comes from the emergency command `invite-admin` (`apps/api/src/cli.ts`), run on the VM through Run Command.
- **Signing in.** The password opens a session limited to the second step (5 minutes, 5 attempts); the code or a recovery code makes it full. "Forgot password" needs both the e-mailed link (1 hour, single use) and a code: the mailbox alone does not take over an account. Lost phone and codes: an administrator sends a new activation link, which resets the password and the authenticator.
- **Against guessing.** 5 wrong passwords or codes lock the account for 15 minutes; attempts during the lock neither count nor extend it, and the count starts again once it is over, so that nobody can keep an account locked with one attempt now and then. Per IP, 20 attempts per 15 minutes on sign-in and account pages, 5 on "forgot password". A TOTP code is accepted once. An unknown address takes as long to refuse as a wrong password and gets the same answer; "forgot password" answers at once, before looking the address up or sending anything.

| Secret | Stored as |
| --- | --- |
| Password (12 to 128 characters) | `scrypt` hash (N = 2^17, r = 8, p = 1), random salt |
| Authenticator secret | AES-256-GCM with `MFA_ENCRYPTION_KEY`, which lives on the VM, with a copy in Key Vault (D27), never in the backups: a database copy alone does not give the secrets |
| Recovery codes | HMAC-SHA256 with a key derived from `MFA_ENCRYPTION_KEY`, each usable once: they are short (about 2^49.5 possibilities), so a plain hash could be reversed from a copy of the database by trying them all |
| Session cookie, activation and reset links | 32 random bytes; the database keeps only their SHA-256 |

**Sessions.** The cookie `__Host-session` is `HttpOnly`, `Secure`, `SameSite=Lax`; the page's JavaScript cannot read it, so an XSS flaw cannot steal it. Sessions live in MySQL: signing out or a deactivation ends access at once. Lifetime: 30 minutes idle, 10 hours at most (to confirm with compliance). Every request that changes something must carry an `Origin` equal to the site's address (CSRF); nothing changes through a GET. Some GETs still write in the caller's name (reading receipts, audit rows), so the API also refuses any image, frame, style or script pointing at `/api` (`Sec-Fetch-Dest`), and any request from another host of the same site (`Sec-Fetch-Site: same-site`, which `SameSite=Lax` lets through: under `cloudapp.azure.com` that host may be anyone's), before reading the session. `web` only forwards the visitor's cookie.

**Why Microsoft Graph for e-mail (D16).** Azure blocks outbound port 25 on most subscriptions and Microsoft is retiring basic authentication for SMTP in Exchange Online. The right to send is given in Exchange Online only (RBAC for Applications, role `Application Mail.Send`, scoped to one mailbox), never as an Entra `Mail.Send` consent, which would let a leaked secret send as any mailbox of the company. Check: sending from that mailbox answers `202`, from any other `403`. The client secret expires (24 months at most) and must be renewed before. Setup: `docs/operations.md`, section 9.

## 6. Data, documents and events

The tables and their links: `docs/database.md`. Migration rules: `apps/api/migrations/README.md`.

**Where things are stored.**
- MySQL holds everything but the files, including each document's record (name, size, SHA-256, author, what it is attached to). Every value goes through a `?` placeholder.
- The files sit in Azure Blob Storage (D28), under random names. A document is never modified: a new version is a new file. Nothing in the application deletes one but the purge of uploads never sent; a deleted file stays recoverable 30 days.
- 50 MB at most; PDF, Word, Excel and PowerPoint (2007 and later, no macros), CSV, JPG, PNG; the first bytes must match the extension. An upload is streamed to a temporary file while it arrives, never held whole in memory; it is read once to be stored.
- ClamAV scans every file before it is kept: an infected file is refused and recorded (`document.blocked`). Without ClamAV, the production API refuses every upload rather than keep one unchecked.
- Downloads are always attachments, never opened as a page of the site, and recorded. PDF and images can be previewed: the page draws them itself (PDF.js, XFA off), never the browser's PDF viewer. Files uploaded but never sent are purged after a day.

**The data disk and the secrets.** The database lives on a separate Azure disk mounted on `/data`, kept when the VM is rebuilt (`prevent_destroy`); the OS disk is disposable. The documents are in Azure Blob Storage (D28), the backups in their own storage account (§7). The `.env` lives there too (`/data/secrets/platform.env`, mode 600, root; `/opt/platform/.env` is a link to it), next to the database it opens. Ansible makes the file and writes into it, at each deployment, the settings that are not secret, from `ansible/group_vars/all.yml` (`DOMAIN`, `GRAPH_TENANT_ID`, `GRAPH_CLIENT_ID`, `MAIL_FROM`, `NETDATA_ALERT_TO`, `COMPANY_NAME`, `BRAND`, `FILES_STORAGE_ACCOUNT`, `BACKUP_STORAGE_ACCOUNT`, `KEY_VAULT`), changed through a pull request; it refuses the keys of the secrets (D29). `deploy.sh` generates root's MySQL password on a first installation (an empty `/data/mysql`), and `MFA_ENCRYPTION_KEY`, `MONITOR_PASSWORD` (with its hash) and the MySQL accounts' passwords whenever they are missing, so that changing one is deleting its line and deploying. No secret goes through a command line: the generated ones never leave the VM, except the copy of `MFA_ENCRYPTION_KEY` in Key Vault, and the Graph secret is set in the vault (D27). On the VM, the scripts keep them off the processes' command lines too, which every process sees (Netdata included): tokens in files only root reads, given to `curl` by their name; passwords on stdin or in an environment; the deploy job's `GITHUB_TOKEN` in the script it sends, not as a parameter.

**The audit trail.** Every change is written with its audit row in the same transaction: if the trace cannot be written, the change does not happen. Each row records who, their role at the time, what, the fund, the outcome (`ok`, `denied`, `blocked`, `failed`) and the IP. The table lives in its own database, `platform_audit`, where the API's account can only read and add rows. Administrators and auditors filter it in the app and export it as CSV (cells Excel would run as formulas are neutralised).

**The `events` table: an outbox (D10).** Every business change someone else may react to also writes an event, in the same transaction (`t.run`): the change and its event exist together or not at all.

- Written today: `request.*` (created, taken, status changed, message added, amended, closure proposed, contested, closed, reopened, reminders; `note_added` only in older events, internal notes being off), `publication.published` and `publication.withdrawn`, `official_document.*`. Account and access changes are audited only.
- Fixed envelope columns plus a JSON `detail`; fields are added, never renamed or removed, because consumers outside the app will parse them. An event holds ids and small facts, never what someone wrote or a document: a message's body stays in `messages`, a closure's conclusion and reasons in `request_closures`, which the event names (`closureId`). The one exception to "never removed": the `reason` the four closure events carried until 2026-11, removed before anything outside the app read them.
- Each consumer marks the rows it handled with its own column (`processed_at` is the notification task's), never with a "last id" cursor: MySQL can commit id 10 after id 11.
- The notification task runs in the API process, right after each change and every 30 seconds; reminders and the purge run every hour. In V2, a small relay publishes these rows to Kafka; MySQL stays the source of truth.
- The audit trail proves who did what, for people during a review, and includes sign-ins, downloads, refused accesses, auditor reads and exports; `events` triggers reactions, for programs, and holds business state changes only.

**Growing without Kafka.** Sessions are in MySQL and files go through one storage module (`apps/api/src/files/storage.ts`), which keeps them in Azure Blob Storage in production. Two things still hold state in the API's memory, the rate-limit counters and the live-update connections (`live.ts`): one API container until they move to a shared store. Growth path, in order: a bigger VM, Azure Database for MySQL (private access only), then several API containers or VMs. Every service is an image configured by environment variables, so moving one out is a Terraform resource and a URL, not a code change.

## 7. Backups

The infrastructure can be rebuilt from code; the data cannot. Backups are the rule that cannot be skipped.

**Principles (D7).**
1. **Off the VM, in a store the platform cannot rewrite.** The VM sends each backup to a storage account of its own, in a resource group of its own (`infra/backup.tf`). Each container is immutable for its retention period: a file can be neither changed nor deleted before the period ends. Someone who takes over the VM can neither delete nor encrypt the copies. The containers' rules are left unlocked, by choice (2026-11-25): an administrator of the subscription can still remove a rule, then delete files. Locking them would close that too, irreversibly; it stays possible if compliance asks for it.
2. **The VM adds, never deletes.** It signs in with its own Azure identity, with no key or password, and its role adds and reads files only. No container reaches that identity except `api`, for the documents (D28, `imds-guard.sh`, installed by Ansible): through it, `api` could also add and read backups, never delete one.
3. **Read by the VM, or by an Entra account for the time needed.** The account allows no shared key and no public access, and answers only the VM's subnet and the office's addresses. The VM reads with its own identity (the restore test, a restore). A person downloading a copy needs an explicit role, which nobody holds in normal times: an Owner grants it to themselves, then removes it, both recorded in Azure's activity log. Azure encrypts the files on its disks. There is no encryption key of ours: whoever may read the backups can already read the live database (Run Command), so a key would add little, and losing it would lose every backup.
4. **Complete or absent.** Each file is written as `.tmp`, renamed once complete, then sent with its MD5, which Azure checks.
5. **Watched.** Netdata raises an alert when no complete backup has reached Azure for 74 hours.
6. **Tested.** A restore every month on the VM into a throwaway MySQL container with no network, tables and row counts compared with the live database (`deploy/restore-test.sh`; `docs/operations.md`, section 8, "Restore test"); once a year, a full rebuild on a new VM, timed against the 2-hour target.

**How it runs today** (`backup.sh` and `backup.cron` in `ansible/roles/platform/files/`, installed by Ansible): once a weekday at 18:00 Paris time, before the VM stops at 18:30. Both databases (`mysqldump --single-transaction`: users keep working); the documents are not in it, they have their own storage account (D28). Two days are kept on the VM. At most one working day of data is lost.

| Container | Gets | Kept | Storage tier |
| --- | --- | --- | --- |
| `six-hourly` | The database, from any run other than the 18:00 one | 7 days | Hot |
| `daily` | The 18:00 run | 30 days | Cool |
| `monthly` | The first 18:00 run of each month | 1 year | Cold |

The tier follows the retention: cool and cold bill at least 30 and 90 days. These periods await compliance's answer on retention (§11).

**Current status:** running since 2026-11-25 (first backup sent that day); restore tested on 2026-11-26 with `deploy/restore-test.sh`, then once a month.

**Target, once the VM stays on:** the database every 6 hours (0:00, 6:00, 12:00 into `six-hourly`, 18:00 into `daily`); Netdata's threshold lowered from 74 to 7 hours. Back online after losing the VM: 2 hours (`terraform apply`, deploy, restore). The backups do not contain `.env`: `MFA_ENCRYPTION_KEY` has its own copy off the VM, in Key Vault, which the first deployment takes back when the data disk, and with it the `.env`, was lost (D27).

**When the volume grows.** The database is mostly text. A dump is sent in a single request, which Azure limits to 5,000 MiB: past that, send in blocks. Past 10 to 20 GB of database, move to Percona XtraBackup with binary logs, or to the managed database. Outside production, never real client data.

## 8. Security model and monitoring

**Layers.** A firewall decides what can come in; the reverse proxy handles what came in; the API decides everything else.

| Layer | Rule today (build phase) | What it cannot do |
| --- | --- | --- |
| NSG (Azure, outside the VM) | 443 from the office IPs only (`allowed_web_ips`); 80 from the Internet, for Let's Encrypt's HTTP-01 checks; everything else from the Internet denied, 22 included | See the URL or who is signed in |
| ufw (on the VM) | 80 and 443 from anywhere; everything else closed | Filter ports published by Docker |
| Caddy | Whole site limited to the office IPs (403 otherwise); `/monitor/` limited to them again, plus a password; security headers; JSON access logs with tokens masked | Stop application attacks: that is the API's job |
| API | Session, MFA, the range rule, every admin route checked (administrators; auditors for reading), rate limits per real client IP (`X-Forwarded-For` believed from Caddy alone, found by its name: web and clamav also reach the API) | Nothing outside its own code |

The office IP list exists twice, in `infra/variables.tf` and in the Caddyfile, kept in step by hand. Never change the NSG in the portal: the next `terraform apply` removes it. Opening to CGPs means changing the NSG's 443 rule to the Internet, and removing Caddy's build-phase filter.

**The Docker trap.** A port published by Docker stays reachable even if ufw blocks it: Docker writes its own rules. So only Caddy publishes ports, and the NSG remains the real barrier.

**Port 443 is public once the site opens.** Reaching it only opens a conversation with Caddy: no shell, no files, no published MySQL port. The work is in the application: MFA, lockout and rate limits against stolen or guessed accounts; the one range rule, covered by tests, against the most likely real leak (a user seeing another range); type checks, ClamAV and download-only serving against malicious files; `unattended-upgrades` and images rebuilt at every deployment against flaws in a framework (such as CVE-2025-55182 in React Server Components, December 2025); logs, the audit trail and Netdata to notice an attack. Closing 443 would mean a VPN client for every CGP, or a Zero Trust service outside "VM only".

**Docker networks.** By default every container reaches every other on any port; five networks give each one only the neighbours it needs, and a way out to the Internet only to those that use one (diagram: `docs/architecture.md`). Coming in from the Internet is another matter: only Caddy's published ports.

| From | To | Allowed | Why |
| --- | --- | --- | --- |
| caddy | web :3000, api :4000 | Yes (`app`) | Routing |
| caddy | netdata :19999 | Yes (`monitor`) | The office's dashboards |
| netdata | caddy :2020 | Yes (`monitor`) | Caddy's request statistics and `/api/health` (the site check), a listener that changes nothing |
| web | api | Yes (`app`) | Pages forward the visitor's cookie |
| api | mysql :3306 | Yes (`data`) | Only api shares `data` with mysql |
| api | clamav :3310 | Yes (`antivirus`) | Every upload, before it is kept |
| caddy, api, clamav, netdata | Internet | Yes (`edge`, `antivirus`, `monitor`) | Let's Encrypt; Graph e-mails and the documents in Azure Storage; signature updates (freshclam); alert e-mails |
| api | Azure's metadata service | Yes, api alone (fixed address, `imds-guard.sh`) | The VM's identity, for the documents |
| any container | Azure's WireServer (168.63.129.16, ports 80 and 32526) | **No** (`imds-guard.sh`; its DNS, port 53, stays open) | It hands the VM's agent the extensions' settings, Run Command's parameters included: for root on the VM only |
| web | Internet | **No** | `app` is internal: a flaw that runs code in `web`, the most exposed container, cannot fetch tools or send data out |
| web | mysql, clamav, netdata | **No** | No shared network: the names do not resolve |
| mysql | Internet | **No** | `data` is internal |

**The API trusts no one, `web` included.** From inside a compromised `web`, an attacker can call `api:4000` directly, past Caddy's filters. So `web` holds no database password and no service token, every admin route checks the account's type in the API (`adminOnly`: administrators, and auditors for reading), and rate limits live in Express. A compromised `web` still sees the cookies of users loading pages meanwhile: fast patching and short sessions are the answer.

**Remote code execution: make the container a dead end.** Our code never builds a shell command or evaluates input; SQL is always parameterised. If a flaw runs code anyway, the attacker is in one container, which holds only what it needs (`deploy/docker-compose.yml`). No container mounts `/var/run/docker.sock`: it would give Docker, hence the VM.

| Container | Runs as, hardening | Writes to |
| --- | --- | --- |
| caddy | root in its container; every capability dropped but `NET_BIND_SERVICE`; `no-new-privileges` | `/data/caddy` (certificates); reads the logos read-only |
| web | `node`; `read_only`, `/tmp` in memory; `cap_drop: [ALL]`; `no-new-privileges` | Nothing |
| api | `node`; same as web | `/data/files` |
| mysql | the image's `mysql` user; `no-new-privileges`, default capabilities | `/data/mysql` |
| clamav | the image's defaults; `no-new-privileges`, default capabilities | `/data/clamav` (signatures) |
| netdata | the image's defaults; `pid: host`, `SYS_PTRACE` added; `no-new-privileges` (accepted risk below) | Its own volumes; reads `/proc`, `/sys` and `/data/backup-sent` read-only |

| MySQL account | Rights | Used by |
| --- | --- | --- |
| `app` | Reads and writes `platform`; only reads and adds rows in `platform_audit`; never changes tables | The API |
| `migrate` | Creates and changes the tables of both databases | `deploy.sh`, during migrations |
| `backup` | Reads everything, writes nothing | `mysqldump`, the restore test (`restore-test.sh`), and read-only checks in production (`docs/operations.md`, section 11) |
| `root` | Everything | `deploy.sh`, to run `db-roles.sql` |

MySQL cannot take a right back on one table, so the audit trail has its own database. Even with `api` compromised, the attacker cannot drop tables or rewrite history.

| Who acts on the VM | How |
| --- | --- |
| GitHub Actions | Run Command, through an identity that can only read the VM and run a command on it: Ansible then `deploy.sh` at each deployment, Ansible alone with "Check the VM" (D29) |
| Administrators | Run Command from Cloud Shell (`backup.sh now`, `restore-test.sh`, reads); Azure records who ran what |
| Backups | A root cron task |
| Azure Automation | Starts the VM on weekday mornings, through a custom role that can only read the VM and start it |
| A person, in an emergency | The `overlookadmin` account, SSH key only: open 22 from the office IP for the time of the intervention, or use the serial console. Never add anyone to the `docker` group: controlling Docker is being root on the VM |

**Monitoring (D11).** When everything runs on one VM, nobody else reports an outage. Netdata is served under `/monitor/` on the site's own address (the Azure name allows no `monitor.` subdomain), to the office IPs and a password generated by `deploy.sh` (Caddy holds only its bcrypt hash, and takes the platform's session cookie out of what it passes to Netdata); its alerts go by e-mail through Microsoft Graph with the platform's application (D26). Netdata Cloud is not used.

| Question | How | Status |
| --- | --- | --- |
| Is the VM up? | Azure watches the VM's availability metric and e-mails it@ itself after 5 minutes unavailable (`infra/monitoring.tf`): a VM down sends nothing on its own. The evening shutdown, made from Azure, raises nothing; the morning start, unavailable for its first minutes, would raise a false alert: its e-mails are held for the half hour after it (an alert processing rule, 2026-12-02) | Done |
| Does the site answer? | Netdata calls `/api/health` through Caddy every 5 minutes (Caddy, the API and MySQL together), and alerts after two failures in a row (`overlook_site_down`) | Done |
| Is the site reachable from the Internet? | Not watched yet. Planned: an Azure Monitor availability test calling `/api/health` from three Azure regions every 5 minutes, e-mail sent by Azure when two fail. It would also see a system frozen inside a running VM, which the two above miss | Improvement, once the platform is used for real |
| Is the VM healthy? | Netdata: CPU, memory, disks, network, processes, containers (by id), Caddy's requests; collected every 15 seconds | Done |
| Did the backup run? | Netdata watches `/data/backup-sent`, changed by every complete backup sent to Azure: alert past 74 hours today | Done |
| What happened? | The audit trail (who did what, in the database); every container's logs, Caddy's accesses included, in the VM's journal for 7 days | Done |
| Does a crashed service come back? | `restart: unless-stopped`, health checks on api and mysql | Done |

**Accepted risk: Netdata.** To measure the VM, it sees every process (`pid: host`) and may inspect them (`SYS_PTRACE`): a flaw in Netdata could expose what other processes hold, the API's secrets included. It has neither `SYS_ADMIN` nor `apparmor:unconfined` (its documented setup), nor `docker.sock` (so containers show by id and there is no "container stopped" alert). With `no-new-privileges`, an intruder in its dashboard stays the `netdata` user and cannot become root in the container through a setuid helper. The cost seen so far: the memory modules read from the firmware (SMBIOS), meaningless on a VM, whose alerts are off (`deploy/netdata/netdata.conf`). The risk is accepted because nobody on the Internet reaches it: its own network, Caddy in front, office IPs and a password.

**Known limit: nothing watches the site from outside yet.** A VM down is Azure's alert, a site down on a running VM Netdata's; a system frozen inside a running VM, or the site cut off from the Internet (TLS, NSG), sends nothing. The improvement planned is the Azure Monitor test above, all in Terraform, for a few euros a month:
- 443 opened in the NSG to the `ApplicationInsightsAvailability` service tag (Azure's probes), and Caddy letting `/api/health` alone through for them;
- the alert silenced outside office hours while the VM stops at night (an alert processing rule), lifted when it stays on.

An office machine running the check, the earlier plan, is dropped: it would itself need watching (a morning report), and the alert would still not come from outside.

## 9. CI/CD without SSH

**Why not SSH.** Port 22 would have to be open to GitHub's many, changing runner addresses: as good as open to the Internet. A production private key would have to live in GitHub, and CI secrets do leak (the `tj-actions/changed-files` compromise, CVE-2025-30066, March 2025). Developers' SSH to GitHub is unrelated: outbound, with no effect on the VM.

**The pipeline** (`.github/workflows/deploy.yml`):

1. Every pull request: for `web` and `api`, `npm ci`, `npm run lint` (a `tsc` type check; there is no ESLint), `npm test` (`node --test`), and the production build of `web`; `check-deploy-files` runs `bash -n` (the scripts of `deploy/` and of Ansible's roles), `docker compose config`, `caddy validate` and `ansible-playbook --syntax-check`; `check-infra` runs `terraform fmt -check` and `terraform validate` on `infra/`.
2. Every push to `main`: the same checks again (nothing forces a pull request to pass first, D6), then the `web` and `api` images, pushed to GHCR tagged with the commit SHA; the VM pulls them by digest, so a tag moved since changes nothing, and refuses a commit older than the one running. A second push waits for the first instead of running at the same time.
3. The deploy job signs in to Azure with OIDC (a short-lived token, no Azure secret in GitHub), stops with a clear message if the VM is off (re-run it once the VM is on), then sends through Run Command `deploy/configure.sh`, which applies Ansible on the VM (D29): the system, and the settings of `.env`. If it fails, nothing is deployed. Then it sends `deploy/deploy.sh <sha> <repo> <user> <api digest> <web digest>`, the job's token as a line of the script, never a parameter.
4. `deploy.sh` generates the secrets still missing and brings the Key Vault's in step (D27), fetches this commit's `deploy/` files from GitHub with the job's `GITHUB_TOKEN` (read-only, expires with the job: the VM keeps no GitHub secret), pulls the images, runs `db-roles.sql` (idempotent, every deployment), migrates with the `migrate` account, starts the new version, reloads Caddy, restarts Netdata when its settings changed, and checks the API (database included) and the site; then only this version's `web` and `api` images stay on the VM. On failure, at any step, it returns to the previous version: its images and the files its containers read; migrations are never undone and stay compatible with it. Success is read from its last line, `DEPLOY_OK <sha>`.

The pipeline checks Terraform but never applies it (D24): `infra/` is applied by hand from Azure Cloud Shell with `bash infra/apply.sh`, which refuses any branch but `main`, selects the subscription, shows the plan and applies only after confirmation. The state lives in an Azure storage account created by hand (`azurerm` backend, Entra sign-in, blob-lease locking, with versioning, soft delete and a 30-day version lifecycle set on the account), never in Git.

**Who can put code in production.** Every push to `main` reaches production, as root on the VM. A condition inside the workflow protects nothing, because the same push can remove it; the protections live outside the code.

| Protection | What it prevents | In place |
| --- | --- | --- |
| Write access only for the people allowed to deploy | Anyone else pushing | Yes |
| Federated credential accepting only `main`, subject pinned to the owner's and repository's numeric IDs (`infra/iam.tf`) | A workflow on another branch, or a renamed or recreated repository, getting into Azure | Yes |
| One custom role on the VM only: `virtualMachines/read` and `runCommand/action` | A hijacked workflow touching the rest of the subscription | Yes |
| Ruleset on `main`: pull request approved by someone else, no bypass | One person deploying alone | No (D6) |

**GitHub rules.** Two-factor authentication for every member; third-party actions pinned by commit SHA; minimal `permissions` per job; checkouts without persisted credentials. Dependabot (`.github/dependabot.yml`) proposes the updates of the VM's images, pinned to an exact version, of the npm packages and of the actions, each after 7 days; its security updates are to turn on in the repository settings (owner only).

## 10. Budget and compliance

**Budget.** The VM is the main cost and is billed only while on (office hours during the build phase); the disks, the static IP, the Automation account, the state storage, the documents and backup storage accounts and the Key Vault add a few euros a month. Read the real figure in Azure Cost Management. Free: Let's Encrypt, Netdata, ClamAV, e-mail through Microsoft 365, the sign-in. The real cost is the team's time.

**Compliance, to confirm with compliance and the DPO.**
- DORA (in force since 17 January 2025): Azure and GitHub go into the register of ICT providers, with an exit strategy and an incident procedure.
- GDPR: personal data of CGPs and external managers, and possibly of their clients in uploaded documents.
- AMF: trace the advice received and the decisions, and set their retention periods.
- Session lifetime (30 minutes idle, 10 hours at most) and the range rule's consequence for isolated funds (D17).

## 11. Decisions and open questions

| ID | Decision | Status |
| --- | --- | --- |
| D1 | Hosting: one Azure VM in France Central, the only machine | Settled |
| D2 | Stack: the eleven building blocks of §4, nothing more in V1 | Settled |
| D3 | Sign-in built into the API: password, TOTP, recovery codes; accounts created by administrators only (Entra External ID dropped) | Settled |
| D4 | Database access: `mysql2` and hand-written SQL (Prisma considered: one more abstraction to learn) | Settled |
| D5 | Reverse proxy: Caddy, for automatic HTTPS and a short config (Nginx considered: more configuration, certbot) | Settled |
| D6 | GitHub plan. Options: (a) stay on Free with write access for two people, accepting that one person can deploy alone; (b) if the owner is a user account rather than an organisation, GitHub Pro on it (about $4 a month) for branch protection on `main`, without teams; (c) move the repository to an organisation on Team (about $4 per user a month) for a ruleset with no bypass, merge limited to a team and deployment environments; the OIDC subject (`infra/iam.tf`) and the image names then change. Decide before a third person gets write access or real client data is in production | Open |
| D7 | Backups pushed by the VM, with its own Azure identity, into an immutable storage account of their own (7 days, 30 days, 1 year; the rules left unlocked, as locking cannot be undone), read by the VM's identity, or by an Entra account for the time needed. No encryption key of ours: whoever may read them can already read the live database, and a lost key would lose every backup. Replaces the office pulling copies encrypted with its key, which put an office machine on the critical path. One a weekday at 18:00 for now; every 6 hours once the VM stays on | Done; restore tested on 2026-11-26 |
| D8 | Publishing: a "can publish" permission granted by administrators, no extra account type | Settled |
| D9 | Access: organisations linked to ranges (manager side: one management company; adviser side: any), people following a range chosen by an administrator | Settled |
| D10 | Kafka in V2 only, fed by the `events` outbox; a single broker on the same VM would add 1 to 2 GB of memory and a failure point without any scale. Spark not planned | Settled |
| D11 | Monitoring: Netdata reachable from the office only, its alerts by e-mail to it@, the site checked every 5 minutes (done); a VM down e-mailed by Azure from its availability metric (done, 2026-12-01); a health check run from outside the VM, by Azure Monitor (an improvement for when the platform is used for real; the office machine plan dropped) | Partly done |
| D12 | Container isolation: five Docker networks, web and api read-only and without capabilities, minimal MySQL accounts | Settled |
| D13 | Database: MySQL 8.4 LTS, already known by the team (PostgreSQL considered) | Settled |
| D14 | Encoding: `utf8mb4` / `utf8mb4_0900_ai_ci`; the first tables, in `utf8mb3`, were converted by migration 013 | Settled |
| D15 | Development database: a schema on the office MySQL server; production keeps its own MySQL on the VM, which cannot reach the office | Settled |
| D16 | E-mail through Microsoft Graph from one mailbox, the right given in Exchange only: done in code | Settled; IT to confirm the restriction |
| D17 | The range is the unit of access, never the fund; a fund that needs isolation gets its own range | Settled |
| D18 | Three exclusive account types; administrators and auditors belong to no organisation, and administrators act in no fund; the « Responsable de l'organisation » role is removed | Settled |
| D19 | One kind of request, about one or more funds of one range; the status follows the thread; amendments are versions until the closure is proposed | Settled |
| D20 | The manager side proposes the closure, the adviser side validates or contests it; only an administrator reopens, with a reason | Settled |
| D21 | Request e-mails carry a link only, at most one per request until read, with an opt-out | Settled |
| D22 | ClamAV in V1, uploads refused without it in production; hence a 16 GB VM (Standard_E2bs_v5, also the size this subscription's quota allowed) | Settled |
| D23 | During the build phase the VM runs 09:30 to 18:30 on weekdays (`infra/schedule.tf`); in production `auto_shutdown_enabled = false` | Settled for the build phase |
| D24 | Terraform applied by hand from Cloud Shell (`infra/apply.sh`), never by CI: GitHub's identity can only run commands on the VM | Settled |
| D25 | The code names no company: `COMPANY_NAME` and `BRAND` come from each environment's configuration | Settled |
| D26 | Netdata's alerts by e-mail through Microsoft Graph, with the platform's application: no SMTP relay, no mailbox password | Settled |
| D27 | Azure Key Vault (`infra/keyvault.tf`) for the secrets the VM cannot make again, kept in step by `deploy.sh` with the VM's identity (read only since 2026-11-30; the first copy into a new vault with a right granted for one deployment): a copy of `MFA_ENCRYPTION_KEY`, taken back when missing, and the Graph secret, set there by an administrator. Not the rest of `.env`: the other secrets are made on the VM, and made again by deleting their line | Done (2026-11-26) |
| D28 | The documents in Azure Blob Storage (`infra/files.tf`), with the VM's identity, the api container alone reaching it; out of the backups: a deleted file is recoverable 30 days, the account 14 days. Cheaper than a growing data disk, and independent of the VM | Done (2026-11-25) |
| D29 | Ansible (`ansible/`) for the VM's configuration, a twelfth building block next to D2's: packages, Docker, data disk, firewall, journal, the `.env` and its settings, the backups' script and schedule, the containers' network guard, in one place instead of cloud-init, `init-env.sh`, `set-env.sh` and part of `deploy.sh`. Run on the VM itself through Run Command (`deploy/configure.sh`), no SSH: at each deployment, before `deploy.sh`, and nothing is deployed if it fails; by hand with the workflow "Check the VM" (`check` shows what would change, `apply`). A setting changes through a pull request (`ansible/group_vars/all.yml`), never typed on the VM; the secrets stay made on the VM or kept in Key Vault (D27). Chosen also as a learning exercise: a configure script would have done | Done (2026-11-30: the roles written, applied at each deployment) |

**Open questions.**
- [ ] What retention periods does compliance require for requests, documents, publications, the audit trail and the yearly backup copies?
- [ ] How many accounts, organisations and funds, and what document volume per year (data disk and backup sizing)?
- [ ] In production, how much data may be lost at most: 6 hours (a dump every 6 hours) or 24 hours (one a night)? Both cost the same.
- [ ] Has IT confirmed that the Graph application can send only from the chosen mailbox (`403` from any other)?
- [ ] Who may download a copy of the backups to the office, and when? A restore itself runs on the VM, with its identity; a copy needs an Owner granting themselves read access for the time needed, from an address in `allowed_web_ips`.
- [ ] Should requests have a target response time, beyond the reminders after 5 and 10 business days?

## 12. Before going live, and later

The checklist stays here because it gates the opening to CGPs; the procedures it relies on are in `docs/operations.md`.

- [x] Ubuntu LTS with `unattended-upgrades`, the containers' logs in the VM's journal for 7 days; NSG and ufw on 80 and 443 only, 22 closed; no password login to the VM.
- [x] Only Caddy publishes ports; five networks, `web` and `mysql` with no way out; web and api non-root, read-only, without capabilities; `docker.sock` mounted nowhere.
- [x] Secrets in `/data/secrets/platform.env` (mode 600, root), never in Git; passwords and keys generated on the VM.
- [x] MFA for every account; sessions in MySQL, `__Host-` cookie, `Origin` checked, only hashes stored; rate limits on the address Caddy gives; admin routes checked in the API.
- [x] MySQL accounts from `db-roles.sql`; `app` cannot change or delete a row of `platform_audit`.
- [x] GitHub's Azure identity limited to Run Command on the VM, for `main` only; ClamAV on every upload; Netdata behind the office IPs and a password.
- [x] Backup storage account applied, `BACKUP_STORAGE_ACCOUNT` set, a first backup sent.
- [x] A restore tested: 2026-11-26, `deploy/restore-test.sh` (28 tables, 823 rows); then once a month.
- [x] A copy of `MFA_ENCRYPTION_KEY` off the VM: in Key Vault since 2026-11-26, with the Graph secret (D27).
- [ ] Graph restricted to one mailbox, confirmed by IT.
- [x] Netdata's alert e-mails received: 2026-11-26, the three test levels, to the alert address.
- [ ] VM always on (`auto_shutdown_enabled = false`), backups every 6 hours, Netdata's threshold at 7 hours.
- [ ] D6 decided; Dependabot security updates checked.
- [ ] Opening: NSG 443 to the Internet, Caddy's build-phase filter removed.

**Later.**

| Not in V1 | When |
| --- | --- |
| Outside health check: an Azure Monitor availability test on `/api/health`, its alert e-mail sent by Azure (§8, "Known limit") | An improvement, decided on 2026-11-26; once the platform is used for real |
| Security scans in CI (Trivy, gitleaks) | Once the pipeline is stable |
| End-to-end tests (Playwright) | When the screens stabilise |
| A separate worker and job queue | If notifications or exports slow the API down |
| MySQL metrics in Netdata (account with `PROCESS` and `REPLICATION CLIENT` only) | Once the basics are stable |
| Outbound traffic restrictions on the VM (GitHub, GHCR, Docker Hub, Microsoft, ClamAV mirror, Ubuntu's and Docker's package repositories, Ansible Galaxy only) | After launch |
| Zero Trust access in front of 443 (Cloudflare Access, Entra Private Access) | If the platform must be hidden from the Internet |
| Migrations folded into one starting file: taken from the production schema (`mysqldump --no-data`), run by `migrate.ts` on an empty database only (recorded as applied on an existing one), the old files removed (git keeps them); and a CI job that builds an empty database in a throwaway MySQL and compares its schema with the committed one | With a second environment (a test one), the first time an empty database is built |

## 13. Where the files are

This document says why; the files say how, and they are the reference.

| What | Where |
| --- | --- |
| Network, NSG, public IP; VM, disks | `infra/network.tf`, `infra/vm.tf` |
| The VM's system: packages, Docker, the data disk on `/data`, ufw, the journal, the platform's files and settings; run at each deployment and by hand | `ansible/` (its README), `deploy/configure.sh`, `.github/workflows/check-vm.yml` |
| Office-hours schedule | `infra/schedule.tf` |
| The e-mail Azure sends when the VM is down | `infra/monitoring.tf` |
| Netdata's settings and the platform's alerts (backups, the site check) | `deploy/netdata` |
| The Azure identities and every role they hold: GitHub's deployment (OIDC), the VM's, the Automation account's (its identity itself: `schedule.tf`); custom roles | `infra/iam.tf` |
| Variables (VM size, office IPs), state backend, outputs; applying from Cloud Shell | `infra/variables.tf`, `infra/versions.tf`, `infra/outputs.tf`, `infra/apply.sh` |
| Containers, networks, hardening | `deploy/docker-compose.yml` |
| The containers' logs: 7 days in the VM's journal | `ansible/roles/base/files/journald.conf` |
| HTTPS, office IPs, `/monitor/`, `/brand`, statistics | `deploy/caddy/Caddyfile` |
| The VM's `.env`: names, creation, settings, secrets | `deploy/.env_template`, `ansible/roles/platform/tasks/main.yml`, `ansible/group_vars/all.yml`, `deploy/deploy.sh` |
| Deployment, and the workflow that sends it | `deploy/deploy.sh`, `.github/workflows/deploy.yml` (manual access test: `azure-access-test.yml`) |
| Dependency updates | `.github/dependabot.yml` |
| MySQL accounts and rights | `deploy/db-roles.sql` |
| Backups: the script, its schedule, the storage account, the metadata-service guard, the restore test | `ansible/roles/platform/files/` (`backup.sh`, `backup.cron`, `imds-guard.sh`, `overlook-imds-guard.service`, `docker-imds-guard.conf`), `infra/backup.tf`, `deploy/restore-test.sh` |
| Documents in Azure: the storage account | `infra/files.tf` |
| The Key Vault, and the secrets kept there | `infra/keyvault.tf`, `deploy/deploy.sh` |
| Netdata: settings, backup alert, Caddy statistics, e-mail | `deploy/netdata/` |
| Each environment's logos | `deploy/brand/` |
| Setup, e-mail, backups and restore, Netdata, incidents | `docs/operations.md` |
| API and web architecture; request lifecycle | `docs/architecture.md`, `docs/requests.md` |
| Account types, ranges, who does what; tables and their links | `docs/roles-and-rights.md`, `docs/database.md` |
| Migration rules | `apps/api/migrations/README.md` |

**Still to build.**
- Backups every 6 hours, which need a VM that stays on.

**Sources.** [GitHub: OIDC with Azure](https://docs.github.com/en/actions/how-tos/secure-your-work/security-harden-deployments/oidc-in-azure) · [GitHub: deployment environments](https://docs.github.com/en/actions/how-tos/deploy/configure-and-manage-deployments/manage-environments) · [GitHub advisory, tj-actions/changed-files](https://github.com/advisories/GHSA-mrrh-fwg8-r2c3) · [Microsoft: Run Command on a Linux VM](https://learn.microsoft.com/en-us/azure/virtual-machines/linux/run-command) · [Microsoft: RBAC for Applications in Exchange Online](https://learn.microsoft.com/en-us/exchange/permissions-exo/application-rbac) · [Docker: packet filtering and firewalls](https://docs.docker.com/engine/network/packet-filtering-firewalls/) · [RFC 6238: TOTP](https://www.rfc-editor.org/rfc/rfc6238)

Not verified online: prices, GitHub's plan limits, and Microsoft's SMTP and port 25 policies.
