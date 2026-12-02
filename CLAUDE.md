# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

Overlook is a platform for exchanges between wealth advisers (CGP) and dedicated-fund managers (the management company operating the platform). Nothing names that company in the code: its name (`COMPANY_NAME`) and logos (`BRAND`, `deploy/brand/`) come from each environment's configuration.

**Documentation, all in English:** `REQUIREMENTS.md` (the why and the decisions), `README.md` (overview, running locally, contributing), `docs/architecture.md`, `docs/operations.md` (deploying, Terraform, secrets, backups, e-mail, monitoring, incidents), `docs/requests.md` (the life of a « conseil »), `docs/roles-and-rights.md` (who may do what), `docs/database.md` (every table), `apps/api/migrations/README.md`. Code, comments, API error codes and docs are in English. UI text, URL paths (`/connexion`, `/conseils`, `/admin/comptes`) and commit messages are in French. A « conseil » in the UI is a `request` in the code; a « gamme » is a range (`fund_ranges`).

## Git workflow

**Never push to `main`.** A push to `main` deploys to production. Work on a branch, push the branch and open a pull request with `gh pr create`. Merging is left to the user.

Production commands (`az`, Run Command, Terraform, anything on the VM) are run by a person, never by an agent: give them the commands (`docs/operations.md`).

## Commands

Node.js 24 is required. The API runs its `.ts` files directly, with no build step in dev or tests.

```powershell
cd apps
make install          # npm install in api/ and web/
make dev              # API on :4000 and web on :3000 together (needs apps/api/.env, copied from .env_template)
```

The API's dev configuration is in two files of `apps/api`, loaded in this order (the second wins): `.env_dev`, committed, for the shared settings that hold no secret (port, site address, `FILES_DIR` = `.files`, the folder of uploaded files); then `.env`, never committed, for secrets. Never put a secret in `.env_dev`. An empty line in `.env` (e.g. `FILES_DIR=`) overrides `.env_dev`.

Run these in `apps/api` or `apps/web`:

```powershell
npm run lint          # type check only (tsc --noEmit; web runs `next typegen` first). There is no ESLint.
npm test              # node --test "src/**/*.test.ts"
node --test src/access.test.ts                                   # one test file
node --test --test-name-pattern="health" src/app.test.ts        # tests matching a name
```

These run in `apps/api` only:

```powershell
npm run migrate                              # apply pending migrations to the DB in .env
npm run cli -- invite-admin a@b.fr "Name"    # emergency admin account + activation link
```

When the dev database (`overlook_dev`) is shared by a team, never run `npm run migrate` with a migration of an unmerged branch without agreeing on it.

CI (`.github/workflows/deploy.yml`) runs `npm ci`, `lint` and `test` for both apps, and `npm run build` for web. It also validates `deploy/` (`bash -n`, `docker compose config`, `caddy validate`), `ansible/` (`bash -n` of the roles' scripts, `ansible-playbook --syntax-check`) and `infra/` (`terraform fmt -check`, `terraform validate`). Docker images are built only by CI, never locally. An empty `DATABASE_URL` starts the API without a database, and `/api/health` then reports `not_configured`.

## Architecture

### Request flow

On the VM, Caddy routes `/api/*` to the `api` container (Express), `/monitor/` to Netdata (office only), serves `/brand/*` itself, and sends everything else to `web` (Next.js). In dev, `next.config.ts` rewrites `/api/*` to `localhost:4000`. Either way the browser sees a single origin, so cookies work the same in both setups.

`web` holds no token or secret, and the API decides everything:
- **Server components** call `apiGet()` (`web/src/shared/api/server.ts`). It forwards the visitor's cookie to `API_URL`.
- **Client components** call `api()` (`web/src/shared/api/client.ts`): GET without a body, POST with one.
- The API uses only GET and POST routes.
- Errors come back as `{ error: "<code>" }`, and the web turns each code into a French sentence in `web/src/shared/lib/messages.ts`. When you add an error code to the API, add its message there too.

### API (`apps/api/src`)

- **Wiring.** `createApp({ db, box, mailer, publicUrl, files, hub, afterChange })` in `app.ts` takes every dependency as a parameter, and each `routes/*.ts` file is a factory that receives them. `db` may be `null`, in which case routes answer `unavailable()`.
- **Background work (`tasks.ts`).** Notifications and publication e-mails run right after each change (`afterChange`) and every 30 seconds; reminders on requests left waiting and the purge of unsent uploads run every hour.
- **Live updates (`live.ts`).** Each signed-in page keeps `GET /api/stream` (Server-Sent Events) open; only a hint goes down it ("request 8 changed"), and the page reloads through the usual routes. Connections and rate limits live in process memory: one API container.
- **Uploads (`files/`).** Formats are checked (`formats.ts`), every file is scanned by ClamAV (`scanner.ts`; refused in production without it), then kept (`storage.ts`: Azure Blob Storage on the VM when `FILES_STORAGE_ACCOUNT` is set, a folder on a PC and in the tests).
- **Global middleware, in this order:**
  1. `pageRequestsOnly`: a request whose `Sec-Fetch-Dest` is present and is neither `empty` nor `document` (an image, frame, style or script pointing at `/api`), or whose `Sec-Fetch-Site` is `same-site`, gets 403 before the session is read, because some GETs write in the caller's name.
  2. `sameOrigin`: any request other than GET, HEAD or OPTIONS must carry `Origin` equal to `PUBLIC_URL` (CSRF protection).
  3. `currentUser`: reads the `__Host-session` cookie into `res.locals.user`.
  4. `auditorReadOnly`: auditors get 403 on every change except under `/api/auth/`, and every page they read is audited.
- **Database.** `db.ts` exposes a small `Db` interface: `rows`, `run` and `tx`. Every value goes through a `?` placeholder. The pool uses UTC (`timezone: "Z"`), and the screens convert to Paris time.
  - Inside a `db.tx`, read and write only with its `t`, never with `db`: a transaction holds one of the pool's 10 connections, and a call on `db` waits for another one. Requests doing so at the same moment can take every connection and leave the whole API waiting. What must outlive a rollback (a refused access) is written once the transaction is over (`refuse()` in `routes/requests.ts`).
  - Each connection keeps at most `maxPreparedStatements` (500) prepared statements, because MySQL caps them for the whole server (`max_prepared_stmt_count`) and fails every query past it.
- **Fund access (`access.ts`).** Every query on fund data must go through this file. It holds the one visibility rule: funds are grouped in ranges (« gammes », `fund_ranges`; `funds.range_id`), and a user sees a fund's data if they hold a current `range_access` row on its range and the fund is active, while admins and auditors see everything. A conseil is about one or more funds of one range (`request_funds`): `visibleRequests()` shows it to whoever sees one of them.
  - Who gets a `range_access` row (`docs/roles-and-rights.md`; change that file with any access rule): an administrator links an organisation to a range (`range_organisations`, side `manager` for the one managing it, a `management_company` only, `adviser` for those advising it, any type). Then an administrator makes some of its users follow the range: a `range_access` row with the link's `side`, level `contributor`, started today, no end. `routes/fund-members.ts` holds these rules.
  - Unlinking an organisation ends its people's rows; a row is ended, never deleted (history). `is_lead` marks the range's lead managers: two at most, following it on the manager side.
  - Access periods (`starts_on`/`ends_on`) are Paris calendar days. `currentAccess()` writes today's date into the SQL instead of using a placeholder, so the condition can sit anywhere without shifting the `?` parameters.
  - An existing item the user may not see gets the same 404 as a missing one, and is recorded with `recordDenied()`.
- **Roles** (`sessions.ts`, `SessionUser`; the model and who does what: `docs/roles-and-rights.md`). Three types of account, exclusive:
  - `isAdmin` (« Administrateur »): runs the platform and sees everything, but belongs to no organisation and acts in no fund (no `range_access`);
  - `isAuditor` (« Auditeur »): compliance, sees everything and changes nothing, no organisation;
  - otherwise a user (« Utilisateur »), always in an organisation. Only administrators manage accounts and choose who follows each range (`users.org_admin`, the former « Responsable de l'organisation », is no longer read).
  - `canPublish` is granted by an administrator, never to themselves. `roleOf()` gives the role written into the audit trail.
- **Audit trail (`audit.ts`).**
  - Call `audit()` inside the same `db.tx` as the change it records.
  - Actions are named `area.verb`, with an `outcome` of `ok`, `denied`, `blocked` or `failed`.
  - On the VM the table lives in a separate database, `platform_audit` (`AUDIT_DATABASE`), where the app account may only SELECT and INSERT.
- **Business events (`events` table).** The outbox: read by the notification task today, by a data platform (Kafka) later.
  - Write the event with the transaction's `t` (`t.run(...)`), in the same `db.tx` as the change it describes, never with `db.run`: the change and its event exist together or not at all. The one exception: `request.reminder` (`tasks.ts`), an event with no change to go with it.
  - Fixed envelope columns (`type`, `fund_id`, `request_id`, `author_id`, `created_at`) and a JSON `detail` specific to each type. In `detail`, add fields but never rename or remove one: consumers outside the app will parse it. When one appears, the envelope gets a schema version.
  - Each consumer marks the rows it has handled with its own column (`processed_at` is the notification task's). Never a "last id" cursor: MySQL can commit id 10 after id 11, and the cursor would skip it.
  - An event holds ids and small facts, never what someone wrote or a document: the text stays in its own table (`messages`, `request_closures`), which the event names by id (`closureId`).
  - A new event type also needs: who is told (`sideToTell` in `notifications.ts`), the summary counts (`SUMMARY_TYPES` in `routes/notifications.ts`, appended at the end), the request history filter (`routes/requests.ts`) and its French labels on the web (`entities/notification`, `entities/request`, `entities/audit`). The request lifecycle is described in `docs/requests.md`: update it with any change.
- **Sessions and authentication.**
  - Cookies hold a random token, and the DB stores its SHA-256 hash.
  - Sign-in has two steps: password, then TOTP (`security/totp.ts`). Authenticator secrets are encrypted with `MFA_ENCRYPTION_KEY` (`security/secretbox.ts`).
  - A session ends after 30 minutes idle and lasts 10 hours at most.
  - `routes/helpers.ts` has `limit()`, an in-memory rate limit for each IP.
- **Domain logic** lives in pure, separately tested modules such as `requests.ts` (statuses, outcomes, ISIN check, text cleaning). Route files only read the DB and apply these functions.
- **Official documents** (« Documents officiels »: `officialDocuments.ts`, `routes/official-documents.ts`, `routes/document-categories.ts`). A fund's prospectus, KID, reportings…, each a file of `documents` published in a category (`document_categories`: common ones by the administrators, a fund's own by its lead managers; none chosen: « Autres », no guessing).
  - Rights (`officialDocumentRights` in `access.ts`): the managers following the fund deposit, replace and archive, and change a document's title, date or share class; its lead managers and the administrators move them and add categories (an administrator changes nothing else); archived ones are for managers, administrators and auditors.
  - Replacing archives the old version (`replaces_id`); nothing is deleted. The purge of unsent uploads and the request attachments skip files published as official documents.
- **Publications** (`publications.ts`, `routes/publications.ts`, `newsletter.ts`).
  - Their visibility is in `access.ts` too: `visiblePublications()` lets a user see their own, and the published ones whose target includes them today (everyone with a fund, their organisation, or the members of the targeted funds).
  - Writing and publishing need `canPublish`, administrators included. A published one never changes: a correction is a new publication with `corrects_id`, by its author only, whose target is checked again like any other (an administrator withdraws, never corrects, someone else's).
  - The reading figures and the readers' names: administrators, auditors, and the author while they still manage the targeted funds (`seesReadings` in `routes/publications.ts`).
  - Written like a post on a social network: a title, a text (the `summary` column, 10,000 characters, links made clickable by the page), photos (its JPG and PNG documents, shown in it) and other documents. The form offers no HTML any more.
  - The publication e-mail (`newsletter.ts`) is the only e-mail with content (title and the start of the text, 600 characters). Every other e-mail carries a link only.
  - Photos are drawn from their bytes fetched by the page (`?preview=1`, recorded as a preview): the API refuses an `<img>` pointing at it (`pageRequestsOnly`).
  - The HTML content of the older publications travels as JSON and is shown in a sandboxed `srcdoc` iframe with its own CSP (`web/src/entities/publication`). It is never served as a page of the site. Its images are embedded (`img-src data:` only): nothing is fetched from an address, the platform's pages and tracking pixels included.
- **Tests.** `app.test.ts` starts the real app on a free port with fake databases (`fakeDb`, `scriptedDb`). `scriptedDb` picks its answers by matching SQL text, for example `"FROM sessions s JOIN users u"` and `"INSERT INTO audit_log"`. Rewording those SQL fragments can break the tests.
- **TypeScript constraints:**
  - `erasableSyntaxOnly`: no enums, namespaces or parameter properties.
  - `verbatimModuleSyntax`: use `import type` for types.
  - Relative imports end in `.ts`, which `tsc` rewrites for the `dist/` build.

### Migrations (`apps/api/migrations`)

The full rules are in `migrations/README.md`. In short:
- Files are numbered `NNN_snake_case.sql`, and each holds one change (a few hold several statements, each safe to run again: see the README).
- Never edit a file that has already been deployed. Fix it with a new file.
- Tables use `utf8mb4_0900_ai_ci`.
- Write the audit table as `{{audit_log}}`, never with a database name.
- `docs/database.md` draws every table and its links (Mermaid). A migration that creates, links or drops a table updates it in the same branch; `src/migrations.test.ts` checks the table names only.
- Every migration must stay compatible with the version still running. `deploy.sh` applies migrations before the new version starts, and on failure goes back to the previous version without undoing them.

### Web (`apps/web/src`): Feature-Sliced Design

- **Layers**, top to bottom: `app → views → widgets → features → entities → shared`. Each layer imports only from layers below it.
- **Imports between slices** go through the slice's `index.ts`. Server-only code is imported from `server.ts` (`@/entities/user/server`, `@/shared/api/server`).
- **Route groups.** `app/(auth)` holds the pages before sign-in, with no navbar. `app/(app)` holds the signed-in pages: its layout calls `getMe()` and redirects to `/connexion`.
- **UI.**
  - The look and components copy the sibling app the sibling app, with tokens in `tailwind.config.ts` and `app/styles/globals.css`.
  - The theme is light only, set with `data-theme="light"` on `<html>`.
  - Every screen must work on a phone: tables become cards below 768 px, forms use one column, dialogs go full-screen.
  - Status is shown as a pill with a text label, never by colour alone.
  - Every destructive or radical action (deactivate, remove a right, stop an access, delete, move, change a type, reactivate) asks first, in a `ConfirmDialog` that says its consequences. Only what is frequent and easily undone acts at once (rename, create, tick a follower, move a document).
  - Large lists get a search and spreadsheet-like column filters (`ColumnFilter` in `shared/ui`) when the browser holds the whole list; a list paged by the API needs its filters in the request.

### Infrastructure and deployment

Details: `docs/architecture.md` (containers, networks, Caddy) and `docs/operations.md` (how to run everything).
- **Deployment.** A push to `main` triggers CI, which builds the images (GHCR, tagged with the commit SHA; the VM pulls them by digest) and deploys through Azure Run Command (no SSH): first Ansible (`deploy/configure.sh`, mode `apply`), then `deploy/deploy.sh`, which generates missing secrets, syncs `db-roles.sql`, runs `migrate` with the `migrate` account, starts the new version, checks health, and on failure puts back the previous images and the files their containers read. The VM is off in the evenings and at weekends: the deploy job then fails and must be re-run once it is on.
- **Ansible** (`ansible/`, its README): the VM's system, the same from one version to the next (packages, firewall, journal, Docker pinned by `docker_version`, the data disk, `/opt/platform`, the `.env`'s non-secret settings from `group_vars/all.yml`, `backup.sh` and its cron, the containers' network guard `imds-guard.sh`). The files it installs are in each role's `files/`; `deploy.sh` installs nothing on the system. A setting changes through a pull request on `group_vars/all.yml`. Docker runs with `live-restore`: the containers keep running when it restarts (a change of `daemon.json`, a new patch version), but a new minor or major `docker_version` restarts them all when deployed: merge it at a quiet time. The workflow "Check the VM" runs it by hand (`check`: dry run; `apply`). Never a diff of the `.env` (`diff: false`), never a secret in `ansible/`.
- **Services.** `deploy/docker-compose.yml`: Caddy, web, api, MySQL 8.4, ClamAV and Netdata on five networks (diagram: `docs/architecture.md`). Only Caddy publishes ports; `web` and MySQL are on internal networks only, with no way out to the Internet; Netdata, shared with Caddy only, is served under `/monitor/` to the office (`deploy/netdata`). The Docker Hub images are pinned to an exact version, updated through Dependabot pull requests (`.github/dependabot.yml`).
- **Terraform.** `infra/` is **not** applied by CI. After a merge, a person applies it from Azure Cloud Shell with `bash infra/apply.sh`.
  - Every Azure identity, custom role and role assignment is in `infra/iam.tf` (but the Automation account's own identity, declared with it in `schedule.tf`); the people's roles are not in Terraform (`docs/operations.md`, "Who holds which Azure role").
  - One environment, no modules. Moving a resource to another file is free, but renaming it or putting it in a module destroys and recreates it unless a `moved` block says so.
- **Secrets.** No secret goes through a command line, the operator's or a process's on the VM (every process sees those, Netdata included): in `deploy/*.sh`, tokens go to `curl` as `-H @file` (a file only root reads), passwords on stdin (`read -r MYSQL_PWD` in the mysql container) or in an environment, the deploy job's `GITHUB_TOKEN` as a line of the script it sends. `deploy.sh` makes the missing ones on the VM (to change a MySQL account's or Netdata's password: delete its line, then deploy; `DB_ROOT_PASSWORD`, made only on an empty `/data/mysql`, and `MFA_ENCRYPTION_KEY` are never changed) and keeps in step the Key Vault (`infra/keyvault.tf`, `KEY_VAULT`): a copy of `MFA_ENCRYPTION_KEY`, taken back when missing, and the Graph secret, set there by an administrator. The Ansible role `platform` refuses to write a secret into the `.env` (`docs/operations.md`, section 5).
