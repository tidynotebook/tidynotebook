# Tasks and reminders

Status: approved

A task is a record of its own in a workspace. The Tasks section is the first
item of the rail. A task can have a deadline, a priority, an assignee, a
repeat rule and reminders. A reminder sends a notification through the
notification channels of the assignee: Web Push first, ntfy second, and other
channels later. Both sidebars get a width that follows the pointer.

The owner chose the product rules on 2026-11-30. This design states them and
the architecture that carries them. [Design 029](029-workspace-collaboration.md)
owns roles. [Design 017](017-websocket-sync.md) owns the sync stream.
[Record 0022](../decisions/0022-autosave-and-automatic-versions.md) owns the
note save model, which tasks do not use.

## The problem

The owner keeps tasks as task boxes in a daily note. Claude agents add tasks
from Slack and email with `append_to_note`. Each day the open tasks are copied
by hand into the next daily note. Reminders come from other tools, and the
owner misses them. A task box in Markdown has no deadline, no reminder, no
assignee and no identity across days.

## Scope

In the first release:

- The Tasks section: Inbox, Today, Upcoming, Completed, Assigned to me and
  Assigned to others.
- Task fields: title, description, deadline (a date, with an optional time),
  priority, assignee, repeat rule, source and position.
- Reminders: zero or more for each task, at an absolute time or relative to
  the deadline, plus one automatic reminder at the deadline.
- Notification channels: Web Push for each browser, and ntfy.
- The app icon badge.
- MCP task tools, task scopes, and a consent screen with one row for each
  area.
- Tasks in Trash, search and export.
- A pointer-following width for the left sidebar and for the right side
  region, with drag to hide.
- Natural language input for new tasks and deadlines: dates, times, repeat
  rules, priority and assignee, in English.

Not in the first release: projects, labels, sections, subtasks, comments,
notifications for assignment or completion, a link between tasks and daily
notes, an import of existing task boxes, a morning summary, and buttons on a
notification.

## Owner decisions

1. A task is a separate record. Task boxes in notes stay plain checklists.
2. Tasks is the first item of the rail, before Notes and Calendar. The app
   opens on Tasks, Today. The daily note setting "Open today's note when the
   app opens" still wins when it is on.
3. A task without a deadline is in Inbox. A task is overdue when it is open
   and its deadline is in the past. Nothing is copied from day to day.
4. A repeating task follows its schedule, like Apple Reminders. To complete
   it schedules the next deadline.
5. The workspace is the project. There are no projects in a workspace.
6. Priority is P1 to P4. P4 is the default.
7. Tasks follow the roles of their workspace, like notes. One assignee. The
   default assignee is the creator.
8. Lists show the open workspace. An account setting shows open tasks from
   all workspaces.
9. The rail count and the app icon badge count tasks assigned to the person
   that are overdue or due today.
10. Details show in the right side region on a wide screen and in a sheet on
    a phone.
11. A task has zero or more reminders. Each reminder is one exact time. A
    reminder never repeats. A reminder is absolute or relative to the
    deadline. A relative reminder moves with a repeating task.
12. A task with a deadline time gets an automatic reminder at the deadline.
    An account setting moves it to 10, 30 or 60 minutes before, or turns it
    off.
13. Times float: 09:00 stays 09:00 in the time zone of the account.
14. A notification shows the task name. A setting for each channel hides it.
15. Only reminders notify.
16. Deleted tasks go to the Trash of the workspace.
17. Task tools for MCP use new scopes. The consent screen has one row for
    each area.
18. Notifications use channels, so ntfy and later channels need no change to
    the scheduler.
19. Both sidebars resize, and the right side region gets attention.
20. Reminders ship in the first release.
21. Natural language input ships in the first release, like Todoist.
22. The time zone follows the standard of the operating systems: it is set
    automatically by default, and a switch allows a manual choice.
23. A task assigned to another member shows their initial. The person's own
    tasks show no avatar.

## Domain model

`packages/core/src/tasks/` holds the rules. It imports no I/O.

### Task

| Field          | Rule                                                                  |
| -------------- | --------------------------------------------------------------------- |
| `id`           | UUID from the client, so an offline create can retry.                 |
| `workspaceId`  | The container. A task never moves between workspaces in this release. |
| `title`        | One line, 1 to 500 characters.                                        |
| `description`  | Plain text up to 10 000 characters. Links are recognized on display.  |
| `due`          | None, a local date, or a local date and time.                         |
| `priority`     | 1, 2, 3 or 4. 4 is the default and means none.                        |
| `assigneeId`   | An account that is a member, or none. The creator by default.         |
| `repeat`       | None, or a repeat rule. A repeat rule needs a `due`.                  |
| `occurrenceId` | The identity of the current occurrence. See below.                    |
| `position`     | A stored key used by existing paged API reads.                        |
| `source`       | Optional URL and key, and the OAuth client of the grant.              |
| `state`        | `open` or `completed`.                                                |
| `trashedAt`    | Set when the task is in Trash.                                        |
| `trashToken`   | A new UUID for each Move to Trash.                                    |
| `revision`     | Goes up by one with each accepted change.                             |
| `createdBy`    | The actor of the create: the account, and the grant for an agent.     |
| `createdAt`    | The time of the original create event.                                |

Overdue is not stored. A task is overdue when it is open and its deadline is
in the past for its assignee. A date without a time is past at the end of
that day.

### Time

A deadline is floating: a local date, and an optional local time, with no
offset. A time zone resolves it to an instant. The zone is the one of the
assignee. For an unassigned task it is the zone of the creator, and when the
creator is no longer a member, the zone of the workspace owner.

The account gets two preferences: `timeZone`, an IANA name, and
`timeZoneAutomatic`, on by default. This is the "Set time zone automatically"
rule of iOS, macOS, Android and Windows. The account has one zone at a time,
so every channel and every device agree on each reminder time.

- While the switch is on, a device sends its zone, with the preference version
  that it last read, when the app opens or comes back to the foreground. The
  server ignores a report of the zone that the account already has. It writes
  a new zone only when the switch is still on and the version still matches,
  in one transaction, and discards a stale report. No question is asked.
- While the switch is off, the zone is the one that the person chose in
  Settings, Tasks, and devices send nothing.
- A zone change computes the schedules again (see below). Only reminders that
  are still pending move to the new instant. A reminder of an occurrence that
  is already planned, being sent or sent keeps its state, so moving between
  two zones never sends the same reminder twice. A test uses an eastern
  device, then a western one, then the eastern one again, across a due time. An existing account gets
  the zone of the first device that opens the app after the upgrade. Until
  then, the server uses UTC and plans no reminder for that account.

A local time that does not exist on a day with a clock change resolves to
the first valid minute after it. A local time that occurs twice resolves to
the first one. A relative reminder first resolves the deadline to an instant
with this rule, then subtracts its minutes.

### Occurrences

Each task, also a task in Inbox, has one current occurrence. `occurrenceId`
is a UUID. The client makes the first one in the Create command, so an offline
Complete that is queued after the Create can name it. An Edit that changes the
deadline of a repeating task carries a new occurrence ID from the client,
because the schedule changed. An Edit of the deadline of a task that does not
repeat keeps the occurrence. When Complete moves a repeating task to its next
deadline, the server makes the next occurrence ID with a fixed derivation: a
UUID version 5 with the completed occurrence ID as the namespace and the next
date as the name. A replay gives the same ID, and a schedule that an edit
moved back to an earlier date still gets a new ID.

A Complete names the occurrence that the person saw. `task_completions` is
unique on the task and the occurrence, so a second Complete for the same
occurrence, or a stale Complete for an earlier one, changes nothing.

Each completion has its own `completionId`, which the client makes in the
Complete command. A Reopen names the completion that the person selected. It
applies only when that completion is still the last one of the task. Reopen
deletes the completion row, keeps the event in `task_events`, and puts the
task back on that occurrence and its deadline. A later Complete of the same
occurrence inserts a new row with a new `completionId`, so a delayed Reopen of
the older completion changes nothing.

### Repeat

A repeat rule is a structured value, not a string. It is a subset of the
RFC 5545 rule, so export can write it as an `RRULE`:

- `daily`, `weekdays`, `weekly` with a set of weekdays, `monthly` on a day
  of the month, on the last day, or on the first, second, third, fourth or
  last weekday of a kind (the second Tuesday, the last Friday), `yearly` on a
  month and day.
- An interval of 1 to 365.
- An anchor: the date of the first deadline. Intervals count from it.
- An optional end date. It is inclusive.

A monthly rule on a day that a month does not have uses the last day of that
month. A yearly rule on 29 February uses 28 February in other years.

To complete a repeating task writes one completion row and moves `due` to
the next occurrence of the rule after the current `due`. When that date is
before today in the local calendar of the assignee, the rule moves on to the
first occurrence on or after today. A missed week therefore leaves no
backlog. When today's occurrence has a time that is already past, the task is
overdue at once, which is correct: it is today's task. When no occurrence is
left before the end date, the task becomes `completed`.

The task stays one record with one identity across occurrences.

### Reminders

A reminder belongs to one task:

| Kind        | Value                                     | Resolves to                                       |
| ----------- | ----------------------------------------- | ------------------------------------------------- |
| `absolute`  | A local date and time, and the occurrence | That time, for that occurrence only               |
| `relative`  | Minutes before the deadline, 0 to 40 320  | The deadline of each occurrence minus the minutes |
| `automatic` | None. It follows the account setting      | Like `relative`, with the setting's minutes       |

A task with a deadline time gets the automatic reminder unless the account
setting is Off. A relative or automatic reminder needs a deadline time. An
absolute reminder is bound to the occurrence that was current when it was
set. It is spent after it fires and stays spent when the schedule is
computed again. The next occurrence does not get it. A task can have at most
10 reminders.

### Duplicates from agents

`source.key` is an opaque string from the client, for example a Slack
message ID. `source.clientId` is the OAuth client of the verified grant, never
a value that the agent sends. The database keeps the triple of workspace,
client and key unique. `create_task` with a triple that exists returns the
existing task, after the same access check as a read, and creates nothing. If
that task is in Trash, the answer says so, and the agent can ask the person to
restore it. One message can give two tasks with two keys.

## Natural language input

The person types one line, and the app finds the parts of it:

| Part     | Examples                                                                                                                                                                                        |
| -------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Date     | today, tonight, tomorrow, Friday, next week, next month, in 3 days, 5 Dec, Dec 5, 2026-12-05                                                                                                    |
| Time     | 9am, 9:30, 14:00, noon, at 5pm, in 2 hours                                                                                                                                                      |
| Repeat   | every day, every weekday, every Monday and Thursday, every 2 weeks, every other day, every 2nd Tuesday, every last Friday, every month on the 15th, every year on 3 Mar, every week until 1 Mar |
| Priority | p1, p2, p3, p4                                                                                                                                                                                  |
| Assignee | +Sam, a member of the workspace                                                                                                                                                                 |

- The parser is a pure function in `packages/core/src/tasks/parse/`. It takes
  the text, a reference instant, the time zone of the assignee, the date order
  of the account's locale, the member list and the ranges that the person
  chose to keep as text. It returns the title, the parts with their structured
  values, and the range of each part in the text.
- A relative time such as "in 2 hours" adds elapsed time to the reference
  instant, then converts the result to a floating date and time in the
  assignee's zone. A time that occurs twice resolves to the first one, under
  the rule in "Time", and the result line shows the resolved value before the
  save.
- A repeat phrase is read as a whole before single dates. Its first deadline
  is the first occurrence of the rule on or after today: "every weekday until
  31 Dec" typed on a Saturday starts on Monday and ends on 31 Dec, inclusive.
  "every 2nd Tuesday" is monthly on the second Tuesday. A phrase whose end
  comes before its first occurrence is not recognized, and the result line
  says why.
- `+name` matches the longest complete member name: with members "Sam" and
  "Sam Lee", "+Sam Lee" selects Sam Lee. When two members share the name, the
  text stays literal and a member list opens under the field; the choice
  stores the account ID. An unknown name stays literal. It has no I/O, so the browser runs it
  offline as the person types, and a test can fix "now".
- The grammar is a table of English rules. A later language adds a table. The
  first release has English only.
- The editor shows each part it found as highlighted text and lists the
  result under the field, for example "Tue 2 Dec, 09:00. Repeats every second
  Tuesday". The title is the text without the parts.
- The result line has one button for each part, for example "Keep Friday in
  title". A pointer click on the highlight does the same. The buttons are in
  the tab order after the field, so a keyboard or screen reader user can undo
  any part, not only the last one. A polite live region announces each new
  part and its value, for example "Deadline Friday 4 December. Button to keep
  as text". Text that the person kept stays literal across later edits of
  other words. The chips under the field still change any value. A browser
  test types "Meet Friday team p1", keeps Friday with the keyboard, and saves
  with P1.
- A weekday name means the next such day. Today counts when no time is given
  or the time is still ahead. A date without a year means the next such date.
  A number date follows the date order of the locale. Words that the grammar
  does not know stay in the title.
- The same parser serves the add editor, the phone add sheet, the Add task
  action of the command palette, and the text field at the top of the deadline
  popover.
- MCP tools take structured fields, not free text, so agents get exact
  results.
- A corpus test in `packages/core` holds the phrases above and more, each with
  a fixed reference instant, zone and locale, and the expected title, parts,
  ranges and structured values. It covers midnight, both clock changes, an
  assignee in another zone, a weekday at the current minute, a date without a
  year that is today, `03/04` in both date orders, an end before the first
  occurrence, the first two occurrences of "every 2nd Tuesday", title words
  that look like dates, invalid dates, conflicting parts, and spaced,
  duplicate and unknown member names.
- The parser ships in the chunk of the Tasks section, not the first screen.
  The bundle check in `tools/performance/bundle-policy.ts` gets a limit for
  it.

## Lists and counts

| List               | Content                                                  |
| ------------------ | -------------------------------------------------------- |
| Inbox              | Open tasks with no deadline.                             |
| Today              | Open tasks that are overdue or due today. Overdue first. |
| Upcoming           | Open tasks with a deadline after today, grouped by day.  |
| Completed          | Completions, newest first, grouped by day.               |
| Assigned to me     | Open tasks assigned to the person.                       |
| Assigned to others | Open tasks assigned to another member.                   |

Open task lists sort by the default order, deadline, priority, date added,
or title. The default order uses deadline, then priority. Inbox has no
deadline option. A person can reverse each other option. Tasks without the
selected deadline or priority stay last in either direction. Equal tasks use
the oldest creation date first, then the task ID.

The sort applies within each section. Overdue comes before Today, and
Upcoming days stay in date order. Completed stays in order of completion, with
the newest day first. Each account saves a choice for each open task list. The
browser sorts the combined results after it reads all pages of an open list.

Lists read the open workspace. The account setting "Show tasks from all
workspaces" makes Today, Upcoming and the two Assigned lists read every
workspace of the account, with the workspace name on each row. Inbox and
Completed stay with the open workspace. Cross-workspace lists are paged online
reads with a cache, and a loss of access to a workspace removes its rows from
the cache.

The rail count and the app icon badge count open tasks assigned to the person
that are overdue or due today. The rail count follows the list scope. The
badge counts all workspaces, because reminders come from all workspaces.

## Access

Tasks follow [design 029](029-workspace-collaboration.md): a member reads the
tasks of the workspace, a Viewer cannot change them, and an Editor, Admin or
Owner can. Delete permanently and Empty Trash stay with Owner and Admin, as
for notes. The assignee must be a member. When a member leaves or is removed,
their tasks become unassigned in the same transaction, and their pending
schedule rows and deliveries are cancelled.

Row policies hold the same rule as for files. A SQL function that reads tasks
across workspaces checks membership for each workspace. Notification channels
belong to one account. Only a browser session of that account reads or
changes them. No API key or OAuth grant can.

### MCP scopes and consent

New scopes: `tasks:read` and `tasks:write`. `notes:read` and `notes:write`
keep their meaning.

- `oauthScopeAllowed` in `packages/core/src/identity/oauth.ts` requires
  `notes:read` today. It changes to require at least one read scope of any
  area, with each write scope only next to its read scope.
- The server checks that the accepted scopes are a subset of the request, as
  `oauthConsentScopeAllowed` does now. `offline_access` keeps its rule. A
  consent with every area at No access cannot be sent.
- Discovery metadata lists the new scopes. The tool list keeps all tools, as
  today. A call without the scope gets the existing challenge, which names
  the missing scope.
- An existing grant that wants task access starts a new authorization request
  with the added scopes. The consent screen shows the current choice of each
  area and the new row.
- Each area's records need that area's read scope. Task operations, counts
  and cross-workspace lists need `tasks:read`. Note operations need
  `notes:read`. A mixed read, such as the feed, the snapshot or export, returns
  only the records of the areas that the grant has.
- The entry check of the MCP endpoint in `apps/server/src/mcp/protocol.ts`
  requires `notes:read` today. It changes to accept a grant with any read
  scope. Each tool checks its own area scope and challenges for the exact
  missing scope.

The consent screen in `apps/web/src/features/oauth/consent-view.tsx` changes
from one select to one row for each area. Each row has No access, Read, and
Read and write. The request sets the starting choice of each row. The person
can lower a row and cannot raise it above the request. Two presets above the
rows set every row: Read only, and Everything asked. A later area adds one
row and one scope pair.

This amends records 0225, 0226 and 0227.

## Storage

`packages/storage-server` adds these tables in one migration. Every write by a
person or an agent runs in `transact` under the workspace lock, with the actor
identity, as for notes.

| Table                     | Holds                                                                                                                        |
| ------------------------- | ---------------------------------------------------------------------------------------------------------------------------- |
| `tasks`                   | One row for each task.                                                                                                       |
| `task_reminders`          | The reminders of a task: kind, value, occurrence for an absolute one, spent.                                                 |
| `task_completions`        | One row for each completed occurrence: completion ID, occurrence, date, time, actor. Unique on task and occurrence.          |
| `task_events`             | Append only: actor, grant or device, command, changed fields, time.                                                          |
| `reminder_schedule`       | One row for each reminder and occurrence: the resolved instant, a generation and a state. Unique on reminder and occurrence. |
| `schedule_requests`       | Durable requests to compute schedules again, for one account or one task.                                                    |
| `notification_channels`   | One row for each channel of an account. See below.                                                                           |
| `notification_deliveries` | One row for each schedule row, schedule generation and channel. Unique on the three.                                         |

Indexes:

- `tasks`: workspace and state and due; assignee and state and due; workspace
  and trashed time.
- `reminder_schedule`: state and instant, for pending rows.
- `notification_deliveries`: state and next attempt; claim expiry.
- `task_completions`: workspace and completion time.

A command commits the task, its reminders, its schedule rows, its event, the
mutation receipt and a workspace feed record in one transaction.

### Computing schedules again

`reminder_schedule` rows are derived from the task, its reminders, the zone of
the person whose zone applies, and the automatic reminder setting of the
assignee. A change of a task computes its rows in the same transaction.

A change of an account's zone or automatic setting touches tasks in many
workspaces. The account preference gets a version. The change commits the new
preference, its version and one `schedule_requests` row together. A worker
takes the request, then handles one workspace at a time under that
workspace's lock, in bounded batches, through a narrow database function that
can only compute schedules again. An account has at most one open request: a
new change replaces the version of the open one. A batch writes its rows only
when its version is still the account's current version, so an older batch
that finishes late changes nothing. A schedule row records the preference
version that it used. The planner and the sender check that version again and
skip a row that is older than the account's current version. Tests cover a
delayed device report after a manual change, and two workers that finish out
of order.

## Sync

Tasks use the workspace feed and the snapshot of design 017. They need no live
room of [record 0244](../decisions/0244-live-note-rooms-share-the-sync-websocket.md).

### Feed records

The feed gets these record kinds, each in the transaction of its command:

| Kind              | Carries                                               |
| ----------------- | ----------------------------------------------------- |
| `task`            | The whole task with its reminders and revision.       |
| `task_completion` | One completion row.                                   |
| `task_reopen`     | The task and the occurrence that was reopened.        |
| `task_purge`      | The task ID, after Delete permanently or Empty Trash. |

A task is small, so a feed record needs no second read.

### Protocol version 2

[Record 0086](../decisions/0086-protocol-upgrades-precede-the-breaking-sync-format.md)
requires the protocol upgrade before the new format.

- The changes read in `packages/api-contract/paths/api_workspaces_workspaceId_sync_changes.yaml`
  gets a `version` parameter. Without it, the server uses 1.
- Version 1 gets no task records. For version 1, the server reads the feed
  with a query that skips commits with no record of a version 1 kind, through
  an index on the feed position and a "visible to version 1" flag that each
  commit stores. The page therefore starts at the next visible commit, and an
  empty page means the real end of the feed. A version 1 client stops on an
  empty page, as `packages/sync/src/snapshot.ts` does today, which stays
  correct. The cursor moves to the end of the last whole commit on the page.
  A commit is never split across pages. A test puts a note change after more
  task-only commits than one page holds.
- Version 2 gets all records. The server advertises version 2 only when every
  part works end to end.
- A device that moves from version 1 to version 2 takes a new snapshot,
  because its cursor can already be past task records that it never got. The
  snapshot activation keeps pending commands, drafts and the recovery area.
- The snapshot carries open and trashed tasks with their reminders, the
  completions of the last 90 days, and every completed task that one of those
  completions names, with all its fields. A `task` feed record also carries a
  completed task, so the client always has the title of a completion it shows.
  Older completions and their tasks are an online read.
- The server takes the included areas from the caller's verified grant and
  stores them with the protocol version in the snapshot header. The capture
  reads only those areas. A file item pins one revision. A task item freezes
  the task, its reminders and its recent completions in the capture
  transaction. Each item has exactly one form. Later edits and a Reopen do
  not change a captured page. Existing snapshot rows use version 1. The
  same expiry and cleanup remove the task items with their snapshot.
- The device stores each feed page and its cursor in one IndexedDB
  transaction, so a crash cannot skip a record.

Tests cover a commit with note and task records, a page with only task
records for version 1, and an upgrade with pending work.

### Commands

The queue of `packages/sync` gets a typed task entry next to the note
checkpoint entry. A task entry has a mutation ID, a frozen input, the revision
it saw, and gets a receipt, as a note save does. A retry replays the receipt.
Entries for one task go in order, so an offline create comes before its
edits.

| Command                              | When the revision moved                                                                                                                                                                                         |
| ------------------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Create                               | Not possible. A repeat of the same ID replays the receipt.                                                                                                                                                      |
| Edit fields                          | Applies field by field. A field that changed after the seen revision keeps the newer value, and the answer lists it.                                                                                            |
| Complete                             | Applies when the occurrence matches. Otherwise it changes nothing.                                                                                                                                              |
| Reopen                               | Applies when the named completion is still the last one. Otherwise refused.                                                                                                                                     |
| Reorder                              | Applies with a new position key.                                                                                                                                                                                |
| Add or remove reminder               | Applies when the result is a valid task.                                                                                                                                                                        |
| Move to Trash, Restore               | Applies.                                                                                                                                                                                                        |
| Delete permanently                   | Applies to a task in Trash, for an Owner or Admin. A repeat after the purge replays the receipt.                                                                                                                |
| Empty Trash                          | A workspace command that lists the pairs of task ID and trash token that the device saw. A task is purged only when it is still in Trash with the same token. A task that was restored and trashed again stays. |
| Any other command on a task in Trash | Refused.                                                                                                                                                                                                        |

After a merge, the domain checks the whole task again: a reminder that needs a
deadline time, a repeat rule that needs a deadline, the reminder limit. A
command that would leave an invalid task is refused. A refused command goes to
Needs attention with its input, so the person can apply it again or drop it.

The device does not schedule notifications itself. Browsers have no API for a
scheduled local notification. A reminder made offline fires after its command
reaches the server.

## Notification system

The system has three layers. Each layer knows nothing of the one above it.

```
reminder_schedule  ->  planner  ->  notification_deliveries  ->  sender  ->  channel adapter
   (instants)          (fan out)        (one per channel)        (retries)    (Web Push, ntfy, ...)
```

### Channels

A channel is a place where an account receives notifications.
`notification_channels` has: account, kind, a name, a public configuration,
a sealed secret configuration, enabled, "show the task name", a revision, the
time of the last success, a failure count, and a reason when the app turned
it off.

| Kind      | Public configuration        | Secret configuration          |
| --------- | --------------------------- | ----------------------------- |
| `webpush` | Device name, browser family | Endpoint and keys             |
| `ntfy`    | Server URL, topic           | Access token, when one is set |

`kind` is text that the adapter registry checks, not a database enum, so a new
kind needs no migration. The lock screen switch sets the name choice for existing and new channels. Each channel can change its own choice. Each browser with Web Push is one channel row, bound
to the account that was signed in when it subscribed. Sign out or an account
switch on that browser removes the subscription and the row. The sealed
configuration uses the existing auth sealing helper with a purpose of its own.
A configuration that cannot be unsealed, for example after a key change, turns
the channel off with a reason. The app never shows an endpoint, a token or a
key after it is saved.

### The adapter port

`packages/core` defines the message and the port. `apps/server` holds one
adapter for each kind, in one registry.

```ts
type NotificationMessage = {
  title: string; // the task name, or "Reminder" when the channel hides it
  body: string; // "Due today, 14:00" or "Overdue since Mon 30 Nov"
  url: string; // the task in the app
  tag: string; // task and occurrence, so a second copy replaces the first
  priority: 1 | 2 | 3 | 4;
  badge?: number; // count for the app icon
};

type SendResult =
  | { kind: 'accepted' }
  | { kind: 'retry'; afterSeconds?: number }
  | { kind: 'gone'; reason: string } // turn the channel off
  | { kind: 'refused'; reason: string }; // this message only

interface ChannelAdapter {
  kind: string;
  capabilities: { badge: boolean; replaceByTag: boolean; priority: boolean };
  validate(input: unknown): { public: unknown; secret: unknown }; // create and update
  send(
    message: NotificationMessage,
    config: ChannelConfig,
    signal: AbortSignal,
  ): Promise<SendResult>;
}
```

The registry owns validation, the split of public and secret configuration,
and the map from provider answers to `SendResult`. A new channel kind is one
adapter, one Settings form and one registry entry. The planner, the sender,
the tables and the API stay the same.

### Planner and sender

Both run as jobs in `apps/server`, in every server process.

- A job cycle runs every 15 seconds. It computes schedules, plans deliveries,
  then starts the sender, which drains the available deliveries.
  A new schedule, a changed instant or recipient, or a restored reminder is
  stale if its instant is already more than 5 minutes in the past. The planner claims due
  `reminder_schedule` rows with `FOR UPDATE SKIP LOCKED` in a short transaction. For each row, it
  writes one delivery for each enabled channel of the recipient, with the
  schedule generation and the channel revision, and marks the row planned. A
  row more than 12 hours late is marked stale. A computation that
  gives the same reminder, occurrence, recipient and instant keeps the row,
  its generation and its deliveries, so an edit of the title or the
  description never sends a reminder again. Only a row whose recipient or
  instant changes gets a new generation. Its old deliveries that are not
  `dispatching` or done are cancelled in the same transaction, and the new
  generation gets new rows. A test edits the title after a send that was
  accepted.
- The sender claims due deliveries in a short transaction, with a claim token
  and a claim that expires after 60 seconds.
- Each attempt starts with a dispatch transaction. It locks the task row with
  `FOR SHARE` and checks: the task is open and not in Trash, the occurrence and
  the schedule generation are current, the recipient is still the assignee
  and a member, the account preference version is current, the channel is
  enabled at the same revision, and the 12 hour limit. It builds the message
  with the channel's current "show the task name" setting, sets the delivery
  to `dispatching`, and commits.
- Every command that changes the recipient, the occurrence or the state of a
  task locks the same row with `FOR UPDATE` and cancels its deliveries that
  are not `dispatching`. The two locks order the events: a change that commits
  first stops the send, and a change that commits after the dispatch
  transaction cannot stop it. The commit of `dispatching` is the point where an
  attempt can no longer be cancelled. The title in that message is the one
  that the dispatch transaction read.
- The sender then sends outside any transaction with a timeout of 20 seconds,
  below the claim. It writes the result only when its claim token is still the
  current one and the channel revision is the same. This also holds for
  `gone`.
- A process that stops after a send and before the write leaves a claim that
  expires, so the delivery can go again. Delivery is therefore at least once.
  The `tag` lets Web Push replace a second copy. A cancel cannot recall a
  request that is already sent.
- A retry waits 30 seconds, then 2, 10 and 30 minutes, or `afterSeconds`
  when the adapter gives it, and stops at the 12 hour limit. `gone` turns the
  channel off and shows the reason in Settings, Notifications and in Needs
  attention.

The jobs run with a worker database role that has no table rights. It can
only call these functions, each of which checks its own rule:

| Function                 | Does                                                                                              |
| ------------------------ | ------------------------------------------------------------------------------------------------- |
| `plan_due_schedules`     | Claims due schedule rows and inserts their deliveries for the enabled channels.                   |
| `claim_deliveries`       | Claims due deliveries with a token and an expiry.                                                 |
| `begin_dispatch`         | The dispatch transaction above: the checks under the task row lock, the message, `dispatching`.   |
| `record_delivery_result` | Writes a result for the current token and channel revision, and turns a channel off on `gone`.    |
| `compute_schedules`      | Takes one `schedule_requests` row and computes one bounded batch in one workspace under its lock. |

The functions read the task, the membership, the account preferences and the
channel that they need. Integration tests in `tests/integration` call each one
as the worker role and prove that the role can do nothing else.
The migration and the server derive the worker password from the runtime database
password with HKDF-SHA256 and a dedicated salt and purpose. An upgrade
needs no new secret file. Rotation of the runtime password rotates the
worker password when the migration runs.

### Web Push

The adapter signs with VAPID (RFC 8292) and encrypts the payload (RFC 8291).
The push service of the browser sees only size and time. The service worker
in `apps/web/src/pwa/service-worker.ts` shows the notification with its tag,
sets the badge where the browser supports it, and asks the browser to keep the notification visible until the person acts. A click opens the task in an existing app window when possible.
A click checks access again before it shows the task. The app renews the
subscription each time it opens. A new VAPID key makes every subscription
invalid; each browser subscribes again on its next open, and the old rows
turn off as `gone`. On iPhone, the permission request runs from a tap in the
Home Screen app.

A device can report an older IANA name that PostgreSQL does not install,
such as Asia/Calcutta. Store a name that PostgreSQL accepts and that ICU
recognizes as the same zone, such as Asia/Kolkata. Migration applies the
same rule to saved preferences. If no equivalent exists, migration clears the zone and logs a warning. In automatic mode the device reports its zone again when the app opens.

The badge is set by the push payload, by the app on each list change, at local
midnight while the app is open, and when the device comes back online.

### ntfy

The adapter publishes JSON to the root of the server, with the topic, title,
message, priority and click URL as JSON fields. JSON avoids the encoding
limits of HTTP headers for titles in any language. The token is a bearer
token when one is set. P1 maps to ntfy priority 5, P2 to 4, P3 to 3 and P4
to 3. The ntfy server reads the text, so the Settings form says so next to
"Show the task name".

### Outbound addresses

One pinned HTTPS transport serves every adapter and every test send:

- The URL must use HTTPS. The transport resolves the host, checks the
  address, and connects to that address with the original host name for TLS
  and its certificate check. A DNS change between the check and the connect
  cannot move it.
- It follows no redirect.
- A public address is always allowed. A private address is allowed only for
  an ntfy channel whose host is in the operator setting
  `NOTESAPP_NOTIFY_PRIVATE_HOSTS`, for a self-hosted ntfy on a home network.
  The cloud leaves it empty.

## Search, Trash and export

- Search in the command palette shows task titles of the open workspace in a
  Tasks group, from the local store. A purge removes the task from it.
- Trash follows [record 0026](../decisions/0026-slim-the-save-and-delete-surfaces.md):
  Move to Trash, Restore, Delete permanently and Empty Trash, with no
  automatic emptying. Trash lists notes and tasks as typed entries. Move to
  Trash cancels pending schedule rows and deliveries. Restore brings back the
  reminders that are still in the future. Delete permanently writes a
  `task_purge` feed record and removes the rows. These commands work offline
  through the queue like any other command.
- Workspace export writes `.tidynotebook/manifest.json` and
  `.tidynotebook/tasks.json`. The manifest has a format version and the list
  of entries that the app wrote. `tasks.json` has every task field, the
  reminders and the completions, read in one consistent transaction. Channels
  and push keys are not exported. The archive limits count these entries too.
  The import skips only the two entries that the manifest names, after it
  reads `.tidynotebook/manifest.json` and finds the app's format marker. Other
  files in a `.tidynotebook` folder, such as a note that a person made there,
  import as before. A current import already skips both entries, because
  neither is Markdown or an image. A later
  import reads tasks from the manifest. This extends
  [record 0021](../decisions/0021-portable-markdown-at-rest.md) for the
  archive only. Note text does not change.

## The frame: sidebars that follow the pointer

[Record 0035](../decisions/0035-the-sidebar-width-belongs-to-the-person.md)
gave the left sidebar four steps from 272 to 368 px. In the running app the
drag snaps in 32 px steps, so the edge does not stay under the pointer. Past
the last step the pointer leaves the edge. A drag to the screen edge does not
hide the sidebar. The edge shows no line on hover.
[Record 0137](../decisions/0137-every-page-shares-the-note-column-and-its-side-region.md)
fixes the right side region at 224 px from the extra large width, with no
control.

The new rule, for both:

- The width follows the pointer to the pixel during a drag, between a
  minimum and a maximum: 272 to 480 px on the left, which keeps today's
  smallest panel of 224 px next to the 48 px rail, and 256 to 480 px on the
  right.
- A drag past the minimum by 48 px hides the panel when the pointer is
  released. During a drag, the edge shows the width in pixels. Past the
  threshold, it shows "Release to hide".
- A drag from the edge of a hidden, docked panel opens it.
- A double click on the edge restores the default width.
- The edge shows a 2 px line on hover after 150 ms, and while dragging.
- Each edge is a focusable `separator` (`tabindex="0"`,
  `aria-orientation="vertical"`) with a name ("Sidebar width", "Side region
  width"), `aria-controls` for its panel, `aria-valuemin`, `aria-valuemax`
  and `aria-valuenow` in pixels, and a visible focus outline. The right edge
  is new and follows the same rule.
- Keyboard: arrows move 16 px, Shift and an arrow 64 px, Home and End go to
  the minimum and the maximum, Enter hides and shows.
- The width is stored for each device on release, not on each move. A stored
  step of record 0035 maps once to its pixel width.
- Defaults: left 304 px, as today, and right 288 px. The numbers come from
  measurements in the running app. The note text is 640 px wide with a 24 px
  gutter on each side, so the content column needs 688 px. 304 + 688 + 288 is
  1280, so both panels and the full note fit from a 1280 px wide window. In
  the task details, 224 px (today's width) overflows, 256 px wraps the
  reminder rows, and 288 px wraps nothing.
- The content column keeps at least the note measure plus its gutters, from
  the measured frame width and the computed gutters, not from fixed numbers.
  When the two panels leave less, the right side region covers the content
  edge and keeps its stored width. This overlay starts closed on load and
  navigation. The person opens it with the header button or the palette.
  Its header has the region title on the left and a close button on the right.
  Its open edge has a shadow. Escape closes it and
  returns focus to the control that opened it. When the left sidebar alone
  leaves less, it becomes the drawer that the phone layout already has, and
  keeps its stored width for when it fits again. On a phone the content
  shrinks as today. Browser tests check the defaults at 1279 and 1280 px.
- The header gets a button for the right side region at its right end, the
  mirror of the sidebar button at its left end. In drawer mode the button
  stays hidden unless the page offers a sheet. A palette action does the
  same.

A width set by a person is browser geometry, like an overlay position, which
the design system already allows. The frame sets two custom properties,
`--frame-sidebar-width` and `--frame-side-width`, from one hook, and the two
panels read them through two named classes in `packages/ui`.
`docs/development/design-system.md` gets this contract for the frame
component. `tools/check-design-rules.mjs` allows exactly these two properties,
set from exactly that hook. No other code sets a width this way.

The note contributes its word count, outline and links to the side region.
Notes and History already supply section IDs. The Page component must use
these IDs to show "On this page" when a page has two or more sections.
Tasks pages contribute task details to the same region.

## Operations

The contract changes first, then `pnpm generate`.

| Operation                                                                                                                                    | MCP tool           | Scope         |
| -------------------------------------------------------------------------------------------------------------------------------------------- | ------------------ | ------------- |
| `listTasks`, `getTask`, `countTasks`                                                                                                         | `list_tasks`       | `tasks:read`  |
| `createTask`                                                                                                                                 | `create_task`      | `tasks:write` |
| `updateTask` (fields, reminders, assignee, repeat, position)                                                                                 | `update_task`      | `tasks:write` |
| `completeTask`, `reopenTask`                                                                                                                 | `complete_task`    | `tasks:write` |
| `trashTask`, `restoreTask`, `purgeTask`, `emptyTaskTrash`                                                                                    | None               |               |
| `listCompletions`                                                                                                                            | None               |               |
| `listNotificationChannels`, `createNotificationChannel`, `updateNotificationChannel`, `deleteNotificationChannel`, `testNotificationChannel` | None, session only |               |
| `getPushKey`, `registerPushChannel`                                                                                                          | None, session only |               |
| Task and notification fields in account preferences                                                                                          | None               |               |
| The feed and snapshot reads, with the version parameter                                                                                      | None               |               |

`create_task` without a workspace uses the Personal workspace of the grant's
account.

## Compatibility effects

| Area            | Effect                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        |
| --------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Stored data     | Migration 0048 adds the task tables, account preference fields and feed record kinds. Migration 0049 checks the deadline time and requires each assignee to belong to the workspace. Migrations 0050 to 0052 add reminder dispatch and channel privacy. Migration 0053 allows separate Notes and Tasks grants. The required schema version is 54.                                                                                                                                             |
| Sync protocol   | Version 2. The server accepts 1 and 2. Version 1 clients get no task records. A client that moves to version 2 takes a new snapshot.                                                                                                                                                                                                                                                                                                                                                          |
| Browser data    | A new Dexie version adds tasks, completions and the typed task queue entry.                                                                                                                                                                                                                                                                                                                                                                                                                   |
| Operator config | New secret `NOTESAPP_PUSH_VAPID_PRIVATE_KEY` with its `_FILE` form ([record 0207](../decisions/0207-every-secret-of-the-image-has-an-environment-form.md)). New settings `NOTESAPP_PUSH_VAPID_PUBLIC_KEY`, `NOTESAPP_PUSH_SUBJECT` and `NOTESAPP_NOTIFY_PRIVATE_HOSTS`. `tools/ops/create-secrets.sh` writes the key pair. The three VAPID values are all set or all unset; a partial or mismatched set stops startup with a named error. Without them, Web Push is off and ntfy still works. |
| Network         | The server makes outbound HTTPS calls to push services and to ntfy servers.                                                                                                                                                                                                                                                                                                                                                                                                                   |
| MCP and OAuth   | New scopes and tools. The scope rule no longer requires `notes:read`. Existing grants keep note access and ask again to add task access.                                                                                                                                                                                                                                                                                                                                                      |
| Consent screen  | One row for each area. Existing consents stay valid for their scopes.                                                                                                                                                                                                                                                                                                                                                                                                                         |
| Export archive  | `.tidynotebook/manifest.json` and `.tidynotebook/tasks.json`. Import skips only those entries.                                                                                                                                                                                                                                                                                                                                                                                                |
| Image commands  | No change. `migrate` applies the tables.                                                                                                                                                                                                                                                                                                                                                                                                                                                      |
| Device settings | The stored sidebar step becomes a pixel width.                                                                                                                                                                                                                                                                                                                                                                                                                                                |

## Records

Decisions for this design:

- [Record 0247](../decisions/0247-tasks-belong-to-a-workspace.md). A task is a workspace record outside notes, with occurrences, completions
  and the domain rules above.
- [Record 0248](../decisions/0248-tasks-opens-on-today.md). Tasks is the first sidebar view and the start page. This amends
  [record 0105](../decisions/0105-the-sidebar-shows-one-view-at-a-time.md).
- [Record 0249](../decisions/0249-task-times-follow-the-assignee.md). Times float in the time zone of the assignee's account.
- [Record 0250](../decisions/0250-reminder-delivery-uses-account-channels.md). Notifications go through channels and adapters, with at least once delivery
  and the outbound transport rule.
- [Record 0251](../decisions/0251-consent-grants-access-to-each-area.md). Task scopes and a consent row for each area. This amends records 0225, 0226
  and 0227.
- [Record 0252](../decisions/0252-task-sync-uses-protocol-version-2.md). Sync protocol version 2 with task records, under record 0086.
- [Record 0253](../decisions/0253-workspace-trash-holds-tasks.md). Trash holds tasks under record 0026.
- [Record 0254](../decisions/0254-both-sidebars-follow-the-pointer.md). Sidebars follow the pointer and hide by drag. This supersedes the steps of
  record 0035 and the fixed width of record 0137, and adds the frame geometry
  contract to the design system.
- [Record 0255](../decisions/0255-the-workspace-archive-includes-tasks.md). The export archive holds a manifest and tasks. This extends record 0021.
- [Record 0256](../decisions/0256-task-input-uses-an-offline-parser.md). The browser parses English task input offline and lets the person keep each part as text.

Records 0002, 0022 and 0025 do not change: tasks are outside CodeMirror and
make no note version.

## Delivery

One release, in a series of PRs, each with its tests. The wire format is
settled before any client depends on it.

1. The records and this design.
2. Sidebars that follow the pointer, and the right side region button. This
   is independent and helps every page.
3. The migration with every table, and the core domain: tasks, occurrences,
   repeat rules, reminders, completions, commands and their outcomes, purge,
   and the natural language parser with its corpus test.
4. Storage, the contract operations, and feed records behind the version
   parameter. Version 2 is not advertised yet.
5. The browser store, the typed queue entry, the version 2 upgrade with a new
   snapshot.
6. The Tasks section, lists, details, the phone sheet, search and Trash. The
   server advertises version 2 in this PR, when every part works end to end.
7. The worker role, schedule computation, the schedule requests worker, the
   planner and the sender, with cancellation, and no adapter enabled.
8. The pinned transport, Web Push, the badge, and Settings, Notifications.
9. The ntfy adapter and its Settings form.
10. Scopes, the consent screen and the MCP task tools.
11. Export.

## Risks

- Web Push on iPhone works only in the Home Screen app, and Focus can hide a
  notification. ntfy is the second path for a person who needs more.
- Each server process runs the planner and the sender. Claims keep them from
  doing the same work twice, but a process that stops can send one
  notification twice.
- The badge count from a push can be older than the list on the device. The
  app sets the badge again each time the list changes.
- A person who works across many workspaces with the scope setting on reads
  tasks of workspaces that the device does not sync. Those lists are online
  reads with a cache.
- An account that has not opened the app since the upgrade gets no reminders
  until a device sets its time zone.
