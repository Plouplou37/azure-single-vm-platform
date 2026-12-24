# The database

MySQL. On the VM, MySQL 8.4 runs in its own container with two databases: `platform` for the data, and `platform_audit` for the audit trail alone (see section 8). In dev, everything is in one MySQL schema, `overlook_dev`, the audit table included. (`overlook` is only the name of the Docker Compose project on the VM, not a database.) Tables are created and changed only by the files of `apps/api/migrations/`, applied in order (rules: `apps/api/migrations/README.md`).

This document is kept up to date with every migration: a test (`apps/api/src/migrations.test.ts`) fails when a table created by a migration is not drawn here, or when a table drawn here is created by no migration. The test reads each line made of four spaces, a table name and ` {` as one table: keep that exact form for the boxes.

## How to read the diagrams

GitHub renders them as they are. In VS Code, install the "Markdown Preview Mermaid Support" extension, then open the preview (Ctrl+Shift+V).

- A box is a table, with its main columns. `PK`: the row's key; `FK`: a reference to another table; `UK`: a value unique in the table.
- The ends of a line say how many:

  | End | Reads |
  | --- | --- |
  | `\|\|` | exactly one |
  | `o\|` or `\|o` | zero or one |
  | `}o` or `o{` | zero, one or more |

  Example: `organisations |o--o{ users` reads "an organisation groups zero, one or more accounts; an account belongs to at most one organisation" (administrators and auditors belong to none).
- **Solid line**: a foreign key, which MySQL enforces (a row cannot point to a row that does not exist). **Dotted line**: a reference by id, with no constraint.

Rules shared by every table:
- Instants are UTC (`DATETIME`), shown in Paris time. Calendar dates (`DATE`) are Paris days.
- Almost nothing is deleted, to keep the history: a row is deactivated (`active`), ended (`range_access.ends_on`, with `ended_at` and `ended_by`), archived (`archived_at`) or withdrawn (`publications.withdrawn_at`).

To explore the database live: [DBeaver](https://dbeaver.io/) (free), a MySQL connection to `overlook_dev`, then right-click the database → "View Diagram": it draws the tables and their foreign keys.

## Overview

```mermaid
erDiagram
    organisations |o--o{ users : "groups"
    organisations ||--o{ range_organisations : "manages or advises"
    fund_ranges ||--o{ range_organisations : "linked to"
    users ||--o{ range_access : "follows"
    fund_ranges ||--o{ range_access : "followed by"
    fund_ranges |o--o{ funds : "groups"
    funds ||--o{ fund_share_classes : "has share classes"
    funds ||--o{ fund_contacts : "has contacts"
    requests ||--o{ request_funds : "is about"
    funds ||--o{ request_funds : "concerned by"
    users ||--o{ requests : "writes"
    requests ||--o{ messages : "thread"
    requests ||--o{ request_versions : "versions of the content"
    requests ||--o{ request_closures : "closures"
    requests |o--o{ documents : "attachments"
    funds ||--o{ official_documents : "official documents"
    document_categories ||--o{ official_documents : "classifies"
    documents ||--o| official_documents : "file of"
    users ||--o{ publications : "writes"
    publications ||--o{ publication_funds : "targets"
    funds ||--o{ publication_funds : "targeted by"
    publications ||--o{ publication_recipients : "sent to"
    publications |o--o{ documents : "attachments"
    events ||--o{ notifications : "tells"
    users ||--o{ notifications : "receives"
    users ||--o{ feedback : "sends"
```

The sessions, activation links and recovery codes (section 1) are left out here: they only serve signing in.

## 1. Accounts and organisations

```mermaid
erDiagram
    organisations |o--o{ users : "groups"
    users ||--o{ sessions : "is signed in by"
    users ||--o{ account_tokens : "receives"
    users ||--o{ recovery_codes : "holds"

    organisations {
        bigint id PK
        varchar name UK
        enum type "cgp or management_company; only a management company manages a range"
        bool active "deactivated: its accounts are signed out and can no longer sign in"
    }
    users {
        bigint id PK
        bigint organisation_id FK "required for a user, NULL for an administrator or an auditor"
        varchar email UK
        varchar name
        varchar password_hash "NULL until the account is activated"
        varbinary totp_secret "authenticator app, encrypted"
        bool is_admin "administrator"
        bool is_auditor "auditor, read only"
        bool org_admin "legacy, no longer read (section 9)"
        bool can_publish "« Peut publier »"
        bool newsletter_opt_out "no publication e-mails"
        bool request_email_opt_out "no e-mails about requests"
        bool active
        int failed_logins "wrong passwords or codes in a row"
        datetime locked_until "15 min after 5 failures"
        datetime last_login_at
    }
    sessions {
        char id PK "SHA-256 of the cookie, never the cookie itself"
        bigint user_id FK
        bool mfa_pending "password given, code not yet"
        datetime last_seen_at "30 min without activity: over"
        datetime expires_at "10 h at most"
    }
    account_tokens {
        char id PK "SHA-256 of the link sent"
        bigint user_id FK
        enum purpose "setup (activation, 72 h) or reset (1 h)"
        datetime used_at "a link works only once"
    }
    recovery_codes {
        bigint user_id PK, FK
        char code_hash PK "10 codes per account, HMAC of their SHA-256"
        boolean keyed "converted to the HMAC (065)"
        datetime used_at
    }
```

- **organisations**: the CGP firms and the management companies.
- **users**: one account per person, of one of three types: administrator (`is_admin`), auditor (`is_auditor`) or user, always in an organisation. See `docs/roles-and-rights.md`.
- **sessions**, **account_tokens**, **recovery_codes**: signing in (password, then a 6-digit code), activation, forgotten password and recovery codes.

## 2. Ranges, funds and access

Management company > range (« gamme ») > funds: organisations are linked to a range, and people follow a range. Following a range opens every fund of it.

```mermaid
erDiagram
    organisations ||--o{ range_organisations : "manages or advises"
    fund_ranges ||--o{ range_organisations : "linked to"
    fund_ranges ||--o{ range_access : "followed by"
    users ||--o{ range_access : "follows"
    users |o..o{ range_access : "added or ended by"
    fund_ranges |o--o{ funds : "groups"
    funds ||--o{ fund_share_classes : "has share classes"
    funds ||--o{ fund_contacts : "has contacts"

    fund_ranges {
        bigint id PK
        varchar name UK
        datetime archived_at "deleted after it had been followed"
    }
    funds {
        bigint id PK
        varchar name UK
        bigint range_id FK "its range; NULL: created without one, to put in a range"
        bool active "deactivated: hidden from its followers"
    }
    range_organisations {
        bigint range_id PK, FK
        bigint organisation_id PK, FK
        enum side "manager (manages the range, a single one) or adviser (advises it)"
        bigint added_by "who linked it; NULL: a link created by migration 038"
    }
    range_access {
        bigint id PK
        bigint range_id FK
        bigint user_id FK
        enum side "their organisation's side on the range"
        enum level "always contributor on the rows in force"
        bool is_lead "lead manager, two at most per range"
        date starts_on "the day the person starts following the range"
        date ends_on "their last day; NULL: still following"
        bigint added_by "who added them"
        bigint ended_by "who ended it"
        datetime ended_at "when it was ended"
    }
    fund_share_classes {
        bigint id PK
        bigint fund_id FK
        varchar name "A, I, S, unique within the fund"
        char isin UK
        varchar bloomberg_ticker
        char currency "EUR, USD"
        bool active "closed: kept in the history"
    }
    fund_contacts {
        bigint id PK
        bigint fund_id FK
        varchar name
        varchar role "custodian, the client's contact"
        varchar email
        varchar phone
    }
```

- **fund_ranges**: the ranges of funds. A range is deleted only once empty: never followed, its row goes; followed before, it is archived (`archived_at`, its name suffixed « (supprimée, n° id) » to free it) so that its `range_access` rows keep their range. An archived range shows nowhere.
- **funds**: the funds. A fund is known by its name and belongs to one range. Moving it to another range changes who sees it. A fund without a range is seen by administrators and auditors only.
- **range_organisations**: the organisations linked to each range. A single one manages it (manager side), and it is a management company; one or more advise it (adviser side). Unlinking an organisation deletes the row (the audit trail keeps it) and ends its people's following of the range. `added_by` is NULL for the links migration 038 created from the per-fund accesses given before; migration 057 copied `added_by` as it was.
- **range_access**: who follows each range, among the people of the linked organisations, chosen by an administrator. The side is copied from the organisation's link; `is_lead` marks the lead managers. One row per period: stopping ends the row (last day yesterday), which stays as history. Every visibility rule reads this table (`apps/api/src/access.ts`). See `docs/roles-and-rights.md`.
- **From funds to ranges.** Access was first given per fund, in `fund_organisations` and `fund_access`. Migration 057 turned each existing fund into a range of its own, with the same name, the same organisations and the same followers (ended periods included), so nobody's access changed; the administrators then group funds into ranges. Migrations 066 and 067 dropped the two per-fund tables.
- **fund_share_classes**: each fund's share classes, with their ISIN.
- **fund_contacts**: useful people without an account on the platform.

## 3. Requests and documents

A request is a « conseil » in the app (`docs/requests.md`).

```mermaid
erDiagram
    requests ||--o{ request_funds : "is about"
    funds ||--o{ request_funds : "concerned by"
    funds ||--o{ requests : "first fund"
    users ||--o{ requests : "writes"
    users |o--o{ requests : "taken by"
    requests ||--o{ messages : "thread"
    users ||--o{ messages : "writes"
    requests ||--o{ request_versions : "versions of the content"
    users ||--o{ request_versions : "changes"
    requests ||--o{ request_closures : "closures"
    users ||--o{ request_closures : "proposes, decides, reopens"
    funds |o--o{ documents : "belongs to"
    requests |o--o{ documents : "attached to"
    messages |o--o{ documents : "attached to"
    users ||--o{ documents : "uploads"

    requests {
        bigint id PK
        varchar reference UK "CON-YYYY-NNNNN, given when sent"
        bigint fund_id FK "the first of its funds"
        bigint author_id FK "the adviser who wrote it"
        bigint assigned_to FK "the manager who took it"
        varchar type "always investment_advice; question on the older ones"
        varchar subject
        enum urgency "normal or high"
        date desired_on "legacy: desired date, no longer asked"
        json form "the version in force: its free lines"
        text draft_message "first message of a draft"
        enum status "draft, new, in_progress, waiting_adviser, closing, closed"
        enum outcome "the current closure's: proposed, then validated"
        text outcome_reason "the current closure's « Bilan / conclusion »"
        datetime submitted_at
        datetime updated_at "last activity: reminders count from it"
        datetime closed_at "closure validated by the adviser side"
    }
    request_versions {
        bigint id PK
        bigint request_id FK
        int version "1 when sent, then one per change"
        json form "the content of this version"
        bigint author_id FK
        enum side "the author's side"
        text reason "why it was changed"
    }
    request_closures {
        bigint id PK
        bigint request_id FK
        int version "in force when proposed"
        enum outcome
        text conclusion "« Bilan / conclusion »"
        bigint proposed_by FK "manager side"
        enum decision "validated or contested; NULL: waiting"
        bigint decided_by FK "adviser side (the manager, on closures made before the validation)"
        text contest_reason
        bigint reopened_by FK "an administrator"
        text reopen_reason
    }
    request_funds {
        bigint request_id PK, FK
        bigint fund_id PK, FK
    }
    messages {
        bigint id PK
        bigint request_id FK
        bigint author_id FK
        enum side "the author's side when they wrote it"
        boolean internal "legacy: internal note, manager side only"
        text body "never changed or deleted"
    }
    documents {
        bigint id PK
        bigint fund_id FK "NULL for a publication"
        bigint request_id FK
        bigint message_id FK
        bigint publication_id FK
        varchar name "name shown"
        varchar content_type
        bigint size
        char sha256 "fingerprint: proves the file is intact"
        char storage_key UK "file's name in storage, random"
        bigint uploaded_by FK
    }
```

- **requests**: a request (« conseil » in the app) from the adviser side about one or more funds of one range, handled by the manager side: one conversation for all. Whoever sees one of its funds sees it, except a draft, which only its author sees. Its content (`form`): optional free lines (instrument, ticker, ISIN or theme; buy or sell; amount as typed). Older requests keep their own shape (nature, ISIN, unit, rationale). `status` gained `closing` (« Clôture à valider ») with migration 060.
- **request_funds**: the funds of a request. `requests.fund_id` keeps the first one, for the events envelope.
- **request_versions**: each version of a request's content. Version 1 is the one sent; each change, by either side until the closure is proposed, adds one with its reason. `requests.form` copies the last one.
- **request_closures** (migration 061): each closure of a request, never deleted. The manager side proposes it (outcome, « Bilan / conclusion »), the adviser side validates or contests it (with a reason), an administrator may reopen a validated one (with a reason). The texts people wrote at each step live here: the events only name the row (`detail.closureId`). `requests.outcome`, `outcome_reason` and `closed_at` keep the current closure's, as `requests.form` keeps the current version. The closures made before the table existed were rebuilt from the events (migrations 062 and 063), then their text removed from the events (064).
- **messages**: each request's thread. `side` is NULL on the messages written before the column existed.
- **documents**: the record of each uploaded file. The file itself is in production in Azure Blob Storage (container `documents`, `infra/files.tf`), in the folder `FILES_DIR` in dev, at `<first two characters of storage_key>/<storage_key>`. A file is first uploaded alone, then attached to a request's message when it is sent, to a publication when its draft is saved, or published as an official document. One still unattached after a day is deleted (`purgeUnsentUploads` in `apps/api/src/tasks.ts`), unless it was published as an official document.

## 4. Official documents

```mermaid
erDiagram
    funds ||--o{ official_documents : "official documents"
    funds |o--o{ document_categories : "own categories"
    document_categories ||--o{ official_documents : "classifies"
    fund_share_classes |o--o{ official_documents : "concerns"
    documents ||--o| official_documents : "file of"
    official_documents |o--o| official_documents : "replaces"
    users ||--o{ official_documents : "deposits"

    document_categories {
        bigint id PK
        bigint fund_id FK "NULL: common to every fund"
        varchar name "unique among the common ones and the fund's own"
        int position "order of the cards"
        bool active "deactivated: no more deposits, still shown while it holds documents"
        bool is_default "« Autres »: receives the documents deposited without a category"
    }
    official_documents {
        bigint id PK
        bigint fund_id FK
        bigint category_id FK
        bigint share_class_id FK "the share class concerned, if only one"
        bigint document_id FK, UK "the file: format, antivirus, fingerprint"
        varchar title
        date as_of "the document's date: month of a reporting, date of a prospectus"
        bigint replaces_id FK "the version it replaced"
        bigint created_by FK
        datetime archived_at "no longer in force: replaced or withdrawn"
        bigint archived_by
    }
```

- **document_categories**: the categories of official documents. The common ones (Prospectus, DIC PRIIPs, Reporting, Rapports, TPT, DDQ, Autres) are managed by the administrators; a fund may have more, created by its lead managers or an administrator. Never deleted: deactivated.
- **official_documents**: each fund's official documents. The file itself is a row of `documents`, uploaded then published here. The managers who follow the fund's range deposit, replace (the old version is archived and linked to the new one) or withdraw them; everyone who follows the range sees those in force; the archived ones are for the managers, the administrators and the auditors. Never deleted.

## 5. Publications

```mermaid
erDiagram
    users ||--o{ publications : "writes"
    users |o--o{ publications : "withdraws"
    organisations |o--o{ publications : "targeted by"
    publications |o--o{ publications : "corrects"
    publications ||--o{ publication_funds : "targets"
    funds ||--o{ publication_funds : "targeted by"
    publications ||--o{ publication_recipients : "sent to"
    users ||--o{ publication_recipients : "receives"
    publications |o--o{ documents : "attachments"

    publications {
        bigint id PK
        varchar category
        varchar title
        text summary "the text of the post, 10,000 characters"
        mediumtext html "older ones only, shown in a sandboxed frame"
        enum target "all, organisation or funds"
        bigint organisation_id FK "if target = organisation"
        bool send_email
        enum status "draft, published, withdrawn"
        bigint corrects_id FK "the publication it corrects"
        bigint author_id FK
        datetime published_at
        int recipient_count
        datetime withdrawn_at
        bigint withdrawn_by FK
        text withdraw_reason
    }
    publication_funds {
        bigint publication_id PK, FK
        bigint fund_id PK, FK
    }
    publication_recipients {
        bigint publication_id PK, FK
        bigint user_id PK, FK
        bool at_publication "recipient when published, or a reader who came later"
        enum email_status "NULL: no e-mail asked; else pending, sent, opted_out, failed, skipped"
        datetime read_at "first reading"
    }
```

- **publications**: information sent one way to the advisers, written by the accounts with « Peut publier » (`users.can_publish`), administrators included. A published one never changes: a correction is a new publication pointing to the first.
- **publication_funds**: the funds targeted when the target is "funds". The form offers ranges and writes all the funds of each range chosen: access is given by range.
- **publication_recipients**: who received it, whom the e-mail went to, who read it.

## 6. Events and notifications

```mermaid
erDiagram
    events ||--o{ notifications : "tells"
    users ||--o{ notifications : "receives"
    funds |o..o{ events : "concerns"
    requests |o..o{ events : "concerns"
    users |o..o{ events : "author"

    events {
        bigint id PK
        varchar type "request.created, request.close_proposed, official_document.published…"
        bigint fund_id
        bigint request_id
        bigint author_id
        json detail "ids and short facts, never what someone wrote"
        datetime processed_at "handled by the notification task"
    }
    notifications {
        bigint id PK
        bigint user_id FK
        bigint event_id FK
        datetime read_at "NULL: unread"
    }
```

- **events**: the outbox. Every business change writes an event in the same transaction as the change. No foreign key: an event must stay readable whatever happens to the rows it names. Today the notification task reads it; later, a data platform (Kafka). What people write never goes into `detail`: a message's body stays in `messages`, a closure's conclusion and reasons in `request_closures` (`detail.closureId`).
- **notifications**: one row per person to tell, for the app's bell. Only events about a request notify anyone (`docs/requests.md`).

## 7. Feedback

```mermaid
erDiagram
    users ||--o{ feedback : "sends"
    users |o--o{ feedback : "marks handled"

    feedback {
        bigint id PK
        bigint user_id FK "who sent it"
        varchar page "the address they were on, without its query"
        text body "what they wrote, never changed"
        datetime created_at
        datetime handled_at "NULL: still to deal with"
        bigint handled_by FK "the administrator who marked it handled"
    }
```

- **feedback** (migration 068): what the users tell the team with « Donner mon avis », in the navigation bar: an idea, something missing, a bug. Every account sends one, auditors apart. The administrators read them (Administration › Avis des utilisateurs) and mark each one handled, or reopen it; the auditors read them. Never deleted. The audit trail records each one (`feedback.sent`, `feedback.handled`, `feedback.reopened`) without its text.

## 8. Outside the schema

```mermaid
erDiagram
    audit_log {
        bigint id PK
        datetime created_at
        bigint user_id "who, copied"
        varchar user_email "copied: readable even if the account changes"
        varchar user_role
        varchar action "area.verb, e.g. range.follower_added"
        enum outcome "ok, denied, blocked, failed"
        varchar object_type
        bigint object_id
        bigint fund_id
        json detail "values before and after"
        varchar ip
    }
    schema_migrations {
        varchar version PK "file name of an applied migration"
    }
    counters {
        varchar name PK "e.g. CON-2026"
        bigint value "last number given (BIGINT UNSIGNED)"
    }
```

- **audit_log**: the audit trail, which records who did what and when.
  - On the VM it lives in a database of its own, `platform_audit`, where the application may only read and add rows, never change or delete them. In dev it is a table of `overlook_dev`.
  - No foreign key: the trail depends on no other table.
- **schema_migrations**: the migrations already applied, kept by `apps/api/src/migrate.ts`.
- **counters**: the reference counters, one per prefix and year (`CON-2026`). The number is taken in the transaction that sends the request: two requests sent at the same moment never get the same one.

## 9. Legacy columns and values (to drop)

Left by earlier versions. The application no longer writes them (or only keeps an old value), and a later migration drops each one once no running version reads it: every migration stays compatible with the version still running during a deployment.

| Column or value | What it was | Today |
| --- | --- | --- |
| `users.org_admin` | the former « Responsable de l'organisation » | no longer read: only administrators manage accounts and followers |
| `messages.internal` | internal notes of the manager side | turned off: none is written; the old ones still show to the manager side, the administrators and the auditors |
| `requests.desired_on` | the date the adviser wished for | no longer asked; still shown on the requests that have one, and a draft that had one keeps it |
| `requests.type = 'question'`, `outcome = 'answered'` | the former questions and their outcome « Répondu » | new requests are all `investment_advice`; `answered` is no longer offered |
| `range_access.level = 'reader'` | a read-only access | only on old ended rows, copied by migration 057 from the per-fund accesses; every row in force is `contributor` |
