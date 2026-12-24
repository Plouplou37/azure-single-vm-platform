# Requests

A request (« conseil » in the app) is started by the adviser side about one or more funds of one range, and handled by the manager side: one conversation for all its funds, from the first message to a closure both sides agreed on. The rules are pure functions in `apps/api/src/requests.ts`; the routes (`apps/api/src/routes/requests.ts`) read the database and apply them. Who follows which range, and so who is on which side: `docs/roles-and-rights.md`. The tables: `docs/database.md`, section 3.

## Statuses

| Code | In the app | Meaning |
| --- | --- | --- |
| `draft` | « Brouillon » | being written; seen by its author only, no reference yet, tells nobody |
| `new` | « Envoyé » | sent; nobody on the manager side has taken it yet |
| `in_progress` | « En analyse » | with the manager side |
| `waiting_adviser` | « Attente conseiller » | the manager side answered; waiting for the adviser side |
| `closing` | « Clôture à valider » | the manager side proposed a closure; waiting for the adviser side to validate or contest it |
| `closed` | « Clôturé » | closure validated |

```mermaid
stateDiagram-v2
    [*] --> draft : saved as a draft
    [*] --> new : sent at once
    draft --> new : sent
    draft --> [*] : deleted by its author
    new --> in_progress : taken (manager)
    new --> waiting_adviser : manager replies or amends
    in_progress --> waiting_adviser : manager replies or amends
    waiting_adviser --> in_progress : adviser replies or amends, or a manager takes it
    new --> closing : closure proposed (manager)
    in_progress --> closing : closure proposed (manager)
    waiting_adviser --> closing : closure proposed (manager)
    closing --> closed : validated (adviser)
    closing --> in_progress : contested with a reason (adviser)
    closed --> in_progress : reopened with a reason (administrator)
```

## What moves the status

Nobody sets the status by hand: the thread moves it. (The route `POST /:id/status` stays, but `allowedActions` offers no status, so it answers 409.) "The adviser side" means anyone following the request's range on the adviser side, not only its author; the same for the manager side.

- **Send**: the draft (or a request sent at once) becomes `new`. It gets its reference, `CON-YYYY-NNNNN`, from the year's row of `counters`, in the same transaction; its content becomes version 1; its message, if it has text or attachments, starts the thread.
- **Take** (« Prendre en charge », or « Reprendre le conseil » when a colleague has it): a manager makes it theirs (`assigned_to`) and it goes to `in_progress`, from `new`, `in_progress` or `waiting_adviser`.
- **Reply or amend** (`statusAfterMessage`): the manager side on `new` or `in_progress` hands it to the adviser (`waiting_adviser`), and takes it if nobody had; the adviser side on `waiting_adviser` gives it back (`in_progress`). Otherwise the status stays.
- **Propose the closure**: the manager side, from `new`, `in_progress` or `waiting_adviser`, with one outcome for the whole request and a « Bilan / conclusion » (required). The request goes to `closing`, and is assigned to the proposer if nobody had it. Until the adviser side answers, nobody replies, amends or takes it.
- **Validate the closure**: the adviser side; the request is `closed`, with the outcome and conclusion proposed, and `closed_at` is set.
- **Contest the closure**: the adviser side, with a reason; back to `in_progress`, outcome and conclusion cleared from the request (they stay in the closure, the history and the audit trail).
- **Reopen**: an administrator only, with a reason, on a closed request; back to `in_progress`, outcome, conclusion and `closed_at` cleared.

**Each closure is a row of `request_closures`**, kept for good: the proposal (outcome, version, conclusion, who and when), the adviser side's decision (validated or contested, with the contest's reason), and an administrator's reopening (with its reason). The request holds the current closure's outcome, conclusion and `closed_at`, as it holds the current version's content. The history shows every closure with its texts, read from that table.

Administrators and auditors read every sent request but act on none, except an administrator reopening one.

## Content and versions

- **Funds**: one or more (50 at most), all active, all in one range, which the author follows on the adviser side. A draft may change its funds within one range. `request_funds` holds them all; `requests.fund_id` keeps the first, for the events envelope.
- **Subject**: required to send (200 characters at most). **Message**: optional. **Lines**: optional, 30 at most, each an instrument in free text (ISIN, ticker, name or theme), buy, sell or neither, and an amount as typed; a line with an amount needs an instrument.
- **Urgency**: `normal` (« Normale ») or `high` (« Haute »). A desired date is no longer asked.
- **Attachments**: uploaded first (`POST /api/documents`) on one of the request's funds: allowed format, content matching it, 50 MB at most, then checked by ClamAV (an infected file is refused and recorded; with the antivirus down, nothing is kept). Sending the message attaches them, 10 per message at most; an upload never sent is purged after a day.
- **Versions**: version 1 is the content as sent. Until the closure is proposed, either side may amend the lines, with a reason (« Modifier le conseil »): a new row of `request_versions`, copied into `requests.form`. Nobody has to accept a change; it moves the status like a reply. The closure refers to the last version.
- Messages are never changed or deleted. Internal notes are turned off.

**Outcomes** offered when proposing the closure (`CLOSE_OUTCOMES`): `followed` « Accepté », `partly_followed` « Aménagé », `not_followed` « Refusé », `abandoned` « Abandonné ». `answered` « Répondu » is only shown on the former questions, never offered.

## Events

Every change writes its event (`events`) and its audit row in the same transaction. Envelope: `type`, `fund_id` (the first fund), `request_id`, `author_id`. A draft writes no event, only audit rows (`request.draft_saved`, `request.draft_deleted`).

| Type | Written when | `detail` |
| --- | --- | --- |
| `request.created` | sent | `type`, `reference`, `funds` |
| `request.taken` | taken, or a manager's reply or amendment to a request nobody had taken | `from`, `to` |
| `request.status_changed` | a reply or amendment moved the status | `from`, `to` |
| `request.message_added` | a reply | – |
| `request.amended` | a new version | `version` |
| `request.close_proposed` | the manager side proposes the closure | `from`, `outcome`, `version`, `closureId` |
| `request.close_contested` | the adviser side contests it | `outcome`, `closureId` |
| `request.closed` | the adviser side validates it: the final closure | `from`, `outcome`, `version`, `proposedBy`, `closureId` |
| `request.reopened` | an administrator reopens it | `previousOutcome`, `closureId` |
| `request.reminder` | the hourly task, no author | `level` (1 or 2), `days` |

`request.note_added` (an internal note of the manager side, told to the manager side) is in older events only: internal notes are turned off, and none is written any more.

What people write never goes into an event: a message's body stays in `messages`, a closure's conclusion and reasons in `request_closures`, which the closure events name (`closureId`). Until migration 064, these four events also carried the text, as `reason`: that migration removed it from the older ones, before anything outside the application read them.

## Who is told

The notification task (`apps/api/src/notifications.ts`) runs right after each change, and every 30 seconds. It tells the current followers of the range of the request's active funds, with an active account in an active organisation, never the author of the event.

| Event | Told |
| --- | --- |
| `created`, `close_contested` | the manager side |
| `taken`, `status_changed`, `close_proposed` | the adviser side |
| `closed` | the manager side (the older closures, made by a manager: the adviser side) |
| `message_added`, `amended` | the side opposite the author (nobody if the author no longer follows the range) |
| `reminder` | the side expected to act: advisers on `waiting_adviser` or `closing`, managers on `new` or `in_progress` |
| `reopened` | both sides |

- **The bell**: always, one `notifications` row per person, updated live on their open pages. Opening the request marks its notifications read.
- **E-mail**: a link to `/conseils/<id>` only, never content. At most one per request until the person has been back to it: while they still have an unread notification on that request, the next events go to the bell only. Someone who turned these e-mails off on their account page (`users.request_email_opt_out`) gets the bell only.

## Reminders

Every hour (`createReminders` in `apps/api/src/tasks.ts`), each open request (neither draft nor closed) whose first fund is active is checked: business days are counted after the Paris day of its last activity (`requests.updated_at`) up to today. Business days are weekdays that are not French public holidays (`apps/api/src/calendar.ts`, metropolitan France, Easter-based ones included): something done on a Monday is 5 business days old the next Monday. After 5 business days a first reminder, after 10 a second, each once since the last activity, then no more. Any activity (send, reply, amendment, take, a closure step) restarts the count; a reminder does not.

## Who sees a request

`visibleRequests()` (`apps/api/src/access.ts`): a user sees a request if they see one of its funds, that is, they follow its range today and the fund is active. Administrators and auditors see every request. A draft exists for its author only: nobody else sees it, administrators and auditors included. A request one may not see gets the same 404 as a missing one, and the attempt is recorded (`recordDenied`). Reading a sent request is recorded in the audit trail (`request.viewed`).
