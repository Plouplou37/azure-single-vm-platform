# Roles and rights

Who is who on the platform, and who may do what. This document is the reference. The API checks every rule on every request: hiding a button in the site would not be enough.

## In one sentence

An **account** is one of three types: administrator, auditor or user. A **user** always belongs to an **organisation**. Funds are grouped in **ranges** (« gammes »: management company > range > funds). An organisation is **linked to a range**, managing or advising it; an administrator chooses who among its people **follows** the range, and so every fund of it. A person's side on a range (manager or adviser) is their organisation's.

## The entities

| Entity | What it is |
| --- | --- |
| Organisation | A CGP firm, or a management company (the one running the platform included) |
| Account | A person, who signs in with a password and a 6-digit code |
| Range | A set of funds managed together; rights are given per range |
| Fund | A dedicated fund, or a distributor fund; it belongs to one range |
| Link | An organisation linked to a range: managing it (a single one per range) or advising it (one or more) |
| Following | A person of a linked organisation who follows the range: they see every fund of it and act in them, on their organisation's side |

## The three types of account

The type is chosen when the account is created, and an account has only one.

| Type | Organisation | Sees | May |
| --- | --- | --- | --- |
| **Administrator** (« Administrateur ») | none | everything | run the platform: organisations, accounts, ranges, funds, share classes, contacts, access (who follows each range). Acts in no fund (no request, no upload on a fund; with « Peut publier », a publication's attachments) |
| **Auditor** (« Auditeur ») | none | everything | change nothing; every page they read is recorded in the audit trail |
| **User** (« Utilisateur ») | always one | the funds of the ranges they follow | act in those funds, according to their side |

Next to the type:
- **« Peut publier »** (can publish): the right to write publications. An administrator grants it, never to themselves.
- The former « Responsable de l'organisation » role no longer exists: only administrators manage accounts and choose who follows each range (`users.org_admin` is no longer read, `docs/database.md`).

## The place on a range

An administrator creates the ranges, then the funds in a range. Opening a range takes two steps:
1. an administrator **links an organisation to the range**, **managing** it (it manages its funds: a single one, necessarily a management company) or **advising** it (it advises them: one or more, CGP firms or a management company for distributor funds);
2. an administrator **ticks who among its people follows the range**.

Whoever follows a range sees every fund of it, including those added later. Moving a fund to another range changes who sees it: those following its new range, no longer those of the old one. A single fund of a range cannot be opened to someone on its own: that takes a separate range.

On each fund of a range they follow, a person is:
- **Manager** if their organisation manages the range: they handle its requests, deposit the fund's documents, publish for it;
- **Adviser** if their organisation advises it: they write requests (a CGP, or the management company advising a distributor fund).

The same organisation may manage one range and advise another: the management company running the platform manages its dedicated funds, and advises the distributor funds managed elsewhere. That is why the side is decided by the link, range by range, not by the type of organisation.

An administrator only chooses whether someone follows the range: no dates, no level. They follow it from today until they stop. The `range_access` rows still store `starts_on`, `ends_on` and `level`, for the history (`docs/database.md`). Unlinking an organisation from a range ends the following of all its people at once.

Each range has **two lead managers at most** ★ (« Gérant principal »): its main contacts, shown on the sheet of each of its funds, chosen by an administrator among those following it on the manager side.

## Requests

A request (« conseil » in the app) is about one or more funds of one range: one conversation for all, seen by whoever sees one of its funds. The adviser side writes and sends it; the manager side takes it; both sides reply and amend it until the closure is proposed. The manager side proposes the closure, with one outcome and a « Bilan / conclusion »; the adviser side validates it or contests it (« Clôture à valider »). Only an administrator reopens a closed request, with a reason. Nobody sets the status by hand: the thread moves it. The full life of a request: `docs/requests.md`.

## An example

```mermaid
flowchart LR
    subgraph plateforme["Accounts without an organisation"]
        anne["Anne<br/>Administrator"]
        julie["Julie<br/>Auditor"]
    end
    subgraph sgp["Example Asset Management"]
        lea["Léa"]
        paul["Paul"]
        julien["Julien"]
    end
    subgraph cab["Cabinet Martin"]
        marc["Marc"]
        sophie["Sophie"]
        hugo["Hugo"]
    end
    maxima(["Range Maxima<br/>Maxima Actions, Maxima Oblig"])
    sgp == "manages" ==> maxima
    cab == "advises" ==> maxima
    paul -. "follows, lead manager" .-> maxima
    julien -. "follows" .-> maxima
    marc -. "follows" .-> maxima
    sophie -. "follows" .-> maxima
```

- **Anne**, administrator, created the Maxima range and its two funds, both organisations and the accounts of their people, then chose who follows the range. She sees everything, but writes no request and uploads no document to a fund.
- **Julie**, auditor (compliance, the RCCI), sees everything and changes nothing.
- **Paul** and **Julien** are managers of both Maxima funds, because Example Asset Management manages the range; Paul is its lead manager.
- **Marc** and **Sophie** are advisers of both funds, because Cabinet Martin advises the range. Hugo, of the same firm, does not follow it and sees neither fund; nor does Léa.

## Who does what

| Action | Administrator | Auditor | Manager-side user | Adviser-side user |
| --- | --- | --- | --- | --- |
| See a fund and its sheet | all | all | those of their ranges | those of their ranges |
| Create organisations, ranges, funds, share classes, contacts; move a fund to another range; delete an empty range | yes | – | – | – |
| Create an account | any type | – | – | – |
| Rename an account | yes, their own included | – | – | – |
| Send a new activation link (the current password, authenticator and recovery codes stop working) | yes, not for themselves | – | – | – |
| Move someone to another organisation | yes; their range access ends | – | – | – |
| Deactivate an account (signed out at once, range access ended) | yes, not their own | – | – | – |
| Deactivate an organisation (its accounts are signed out and cannot sign in; their range access rows are kept) | yes | – | – | – |
| Link an organisation to a range | yes | – | – | – |
| Choose who follows a range | yes | – | – | – |
| Choose the lead managers (two at most) | yes | – | – | – |
| Write and send a request | – | – | – | yes |
| Take a request (« Prendre en charge ») | – | – | yes | – |
| Reply to a request, amend its content (until the closure is proposed) | – | – | yes | yes |
| Propose the closure (outcome and « Bilan / conclusion ») | – | – | yes | – |
| Validate or contest the closure (« Clôture à valider ») | – | – | – | yes |
| Reopen a closed request, with a reason | yes | – | – | – |
| Attach a file to a request | – | – | yes | yes |
| See the official documents in force | all | all | their funds | their funds |
| Deposit, replace, withdraw an official document; change its title, date or share class | – | – | yes | – |
| Move an official document, create a category of the fund's own | yes | – | if lead manager | – |
| See the archived official documents | yes | yes | yes | – |
| Manage the common document categories | yes | – | – | – |
| Write a publication (target: everyone, an organisation, or ranges, each chosen whole) | with « Peut publier »; ranges: any, and an active fund in no range | – | with « Peut publier »; ranges: those they follow on the manager side | with « Peut publier »; everyone or an organisation only |
| Withdraw a publication | any | – | their own | their own |
| Correct a publication (a new one linked to it, same target) | their own | – | their own, while they still manage its funds | their own |
| See who received and read a publication (figures, names) | all | all | their own, while they still manage its funds | their own |
| Send feedback to the team (« Donner mon avis ») | yes | – | yes | yes |
| Read the feedback (Administration › Avis des utilisateurs) | yes | yes | – | – |
| Mark a feedback handled, or reopen it | yes | – | – | – |
| Read the audit trail | yes | yes | – | – |
| Export the audit trail (CSV; the export is itself recorded) | yes | yes | – | – |

## Guard rails

- An administrator does not deactivate their own account, and does not grant themselves « Peut publier »: another administrator does it. So the last active administrator can never be deactivated.
- An administrator or an auditor never has an organisation, nor follows a range. The emergency command `cli invite-admin` applies the same rule to an existing account.
- The e-mail address identifies the account: it is unique and does not change. The name is only a label (two accounts may share one): only an administrator changes it.
- Moving a user to another organisation ends their range access, and takes back « Peut publier »: what they saw and published came from their former organisation. An administrator gives it again if needed.
- Deactivating an account is the person leaving: their sessions are closed, their pending activation or reset link stops working, and their range access ends, with their lead manager star. They disappear from the follower lists of the ranges, but stay in the list of accounts. Nothing is deleted. Reactivated, they follow no range until someone ticks them again.
- Deactivating an organisation signs its accounts out, stops them signing in and cancels their pending activation or reset links; their range access rows stay as they are, so reactivating it gives the accounts back as they were (an account not yet activated gets a new link from an administrator).
- Unlinking an organisation from a range ends the following of all its people on that range. Nothing is deleted: their messages and documents stay, and their past access stays in the history.
- Someone may follow a range only if their organisation is linked to it. A single organisation may manage it, and it is a management company: a CGP firm can only be linked as an adviser, and a management company managing a range cannot become a CGP firm.
- A fund without a range is seen only by administrators and auditors, until it is put in one.
- A range is deleted only once empty: its funds must first move to another range. Its organisations are unlinked and its following ends. A range nobody ever followed disappears; one followed before is archived, renamed (« (supprimée, n° …) ») to free its name, and its past access stays in the history.
- Every change is written to the audit trail, in the same transaction as the change.

## In the code

- The types of account: `apps/api/src/routes/admin.ts` (creation, name, organisation, « Peut publier », activation link, deactivation).
- The ranges, the funds, the organisation ↔ range links, the following and the lead managers: `apps/api/src/routes/reference.ts` (administration), with the rules of `apps/api/src/routes/fund-members.ts`.
- Fund visibility: `apps/api/src/access.ts`, the one rule, read by every route.
- Requests: `apps/api/src/requests.ts` (statuses and who may do what), `apps/api/src/routes/requests.ts`, `apps/api/src/notifications.ts` (who is told).
- Official documents: `apps/api/src/routes/official-documents.ts`, with the rule `officialDocumentRights` of `apps/api/src/access.ts`; the common categories: `apps/api/src/routes/document-categories.ts`.
- Publications: `apps/api/src/routes/publications.ts`, with `visiblePublications` and `publishableFunds` of `apps/api/src/access.ts`.
- The labels shown: `apps/web/src/entities/user/model/types.ts` (`ROLE_LABEL`, `ROLE_HELP`, `roleBadge`).
