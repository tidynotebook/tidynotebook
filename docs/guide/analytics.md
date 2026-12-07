# Product analytics

This page is for the person who runs the server. It lists the usage events
that the server can send to an analytics service.

Product analytics is off by default. A self-hosted installation sends no usage
data to anyone. Nothing leaves the server until its operator turns it on.

## What an event holds

An event names an action, such as `task.created`, and a few fixed values.
An event never holds the text of a note or a task, a title, a file name, an
email address or a network address. Each property is a fixed choice, true or
false, or a bounded number. A count or a file size is sent as a range.

Each event has a priority. The operator can stop all events below a priority,
or stop single events.

- **P0**: business facts, such as a sign-up or a subscription change.
- **P1**: core actions and the daily active event.
- **P2**: secondary features.
- **P3**: interface detail with a high volume.

## Turn it on

1. Make a pseudonym key of at least 32 random characters. With Compose, put
   it in the file `analytics_id_key` in your secrets directory:

   ```sh
   openssl rand -base64 48 > "$NOTESAPP_SECRETS_DIR/analytics_id_key"
   ```

2. Add `docker/compose.analytics.yaml` to `COMPOSE_FILE` in `.env`, and set
   `NOTESAPP_ANALYTICS=log` to check the events in the server log.
3. To send the events to PostHog, also add
   `docker/compose.analytics-posthog.yaml`, put the project API key in the
   file `analytics_posthog_key`, and set `NOTESAPP_ANALYTICS=posthog` and
   `NOTESAPP_ANALYTICS_POSTHOG_HOST`.
4. Optional: set `NOTESAPP_ANALYTICS_MIN_PRIORITY` or
   `NOTESAPP_ANALYTICS_DISABLED_EVENTS` to send fewer events.
5. Restart the server.

The [configuration reference](configuration.md#product-analytics) describes
each setting. If you turn analytics on for other people, tell them in your
privacy notice.

## How the events travel

The browser sends its events only to your server, at `/api/ingest`, never
to the analytics service. It sends a batch about each ten seconds, and the
last batch when the page hides. The server checks each event again, turns
the account id into its pseudonym, and sends the events on.
`NOTESAPP_INGEST_RATE_LIMIT_MAX` limits how many batches one client address
sends.

## What a person can stop

Each account has a setting that stops all of its events. A browser that
sends Do Not Track or Global Privacy Control sends no event either. The
server checks both before it sends an event.

## Events

The source `billing` is the hosted billing service. A self-hosted
installation does not send these events.

<!-- analytics-events:start -->
<!-- Made from the catalog. To update it, run
     node -e "import('./packages/core/src/analytics/docs-table.ts').then((m) => console.log(m.analyticsEventTable()))"
     and replace the table. A unit test compares the two. -->

| Event                           | Feature       | Priority | Source  | Meaning                                                                                      | Properties                                                                                                                 |
| ------------------------------- | ------------- | -------- | ------- | -------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------- |
| `account.signed_up`             | account       | P0       | server  | A new account was made: an open sign-up proved its address, or an invited person registered. | `method` (`open`, `invitation`)                                                                                            |
| `trial.started`                 | billing       | P0       | server  | A new account started a timed trial.                                                         | None                                                                                                                       |
| `trial.ended`                   | billing       | P0       | server  | A timed trial ended.                                                                         | `converted` (true or false)                                                                                                |
| `subscription.started`          | billing       | P0       | billing | A paid subscription became active for the first time.                                        | `plan` (`standard`, `pro`); `interval` (`month`, `year`); `seats` (1 to 10000)                                             |
| `subscription.renewed`          | billing       | P0       | billing | A recurring payment of a subscription completed.                                             | `plan` (`standard`, `pro`); `interval` (`month`, `year`); `seats` (1 to 10000)                                             |
| `subscription.plan_changed`     | billing       | P0       | billing | A subscription changed its plan, interval or seats.                                          | `from_plan` (`standard`, `pro`); `to_plan` (`standard`, `pro`); `interval` (`month`, `year`); `seats` (1 to 10000)         |
| `subscription.cancel_scheduled` | billing       | P0       | billing | The billing owner scheduled a cancellation.                                                  | `plan` (`standard`, `pro`)                                                                                                 |
| `subscription.ended`            | billing       | P0       | billing | A subscription stopped covering its accounts.                                                | `plan` (`standard`, `pro`); `cause` (`canceled`, `payment_failed`, `other`)                                                |
| `subscription.payment_failed`   | billing       | P0       | billing | A payment of a subscription failed.                                                          | `plan` (`standard`, `pro`)                                                                                                 |
| `checkout.opened`               | billing       | P1       | billing | A person opened the checkout.                                                                | `plan` (`standard`, `pro`); `interval` (`month`, `year`)                                                                   |
| `user.active`                   | account       | P1       | server  | The first authenticated request of an account on one UTC day. DAU and MAU count this event.  | `client` (`web`, `mcp`, `api`)                                                                                             |
| `account.signed_in`             | account       | P1       | server  | A person signed in.                                                                          | None                                                                                                                       |
| `note.created`                  | notes         | P1       | server  | A person made a note. The welcome note of a new workspace does not count.                    | `source` (`editor`, `mcp`, `api`)                                                                                          |
| `note.trashed`                  | notes         | P1       | server  | A person moved a note to Trash.                                                              | `client` (`web`, `mcp`, `api`)                                                                                             |
| `task.created`                  | tasks         | P1       | server  | A person made a task.                                                                        | `client` (`web`, `mcp`, `api`); `has_due` (true or false); `has_assignee` (true or false)                                  |
| `task.completed`                | tasks         | P1       | server  | A person completed a task.                                                                   | `client` (`web`, `mcp`, `api`)                                                                                             |
| `workspace.created`             | workspaces    | P1       | server  | A person made a workspace.                                                                   | None                                                                                                                       |
| `workspace.member_invited`      | workspaces    | P1       | server  | A person invited someone to a workspace.                                                     | `role` (`owner`, `admin`, `editor`, `viewer`)                                                                              |
| `workspace.member_joined`       | workspaces    | P1       | server  | A person joined a workspace.                                                                 | `role` (`owner`, `admin`, `editor`, `viewer`)                                                                              |
| `note.published`                | publishing    | P1       | server  | A person published a note as a link.                                                         | `client` (`web`, `mcp`, `api`); `password` (true or false)                                                                 |
| `assistant.connected`           | assistants    | P1       | server  | A person connected an assistant app.                                                         | `provider` (`claude`, `chatgpt`, `other`)                                                                                  |
| `note.edited`                   | editor        | P2       | server  | A person changed a note. At most one event per note each hour.                               | `client` (`web`, `mcp`, `api`)                                                                                             |
| `assistant.tool_called`         | assistants    | P2       | server  | A connected assistant called an MCP tool.                                                    | `tool` (one of 23 fixed values); `outcome` (`ok`, `refused`, `failed`)                                                     |
| `search.performed`              | search        | P2       | client  | A person searched the notes. The query is never sent.                                        | `results` (`0`, `1`, `2-10`, `11-100`, `101+`)                                                                             |
| `daily_note.opened`             | daily_notes   | P2       | client  | A person opened a daily note.                                                                | None                                                                                                                       |
| `template.applied`              | templates     | P2       | client  | A person made a note from a template.                                                        | None                                                                                                                       |
| `history.restored`              | history       | P2       | server  | A person restored an earlier version of a note.                                              | None                                                                                                                       |
| `export.started`                | export_import | P2       | server  | A person started an export.                                                                  | `scope` (`note`, `workspace`)                                                                                              |
| `import.completed`              | export_import | P2       | server  | An import completed.                                                                         | `notes` (`0`, `1`, `2-10`, `11-100`, `101+`)                                                                               |
| `attachment.uploaded`           | attachments   | P2       | server  | A person uploaded a file into a note.                                                        | `kind` (`image`, `pdf`, `other`); `size` (`<100KB`, `<1MB`, `<10MB`, `10MB+`)                                              |
| `reminder.scheduled`            | reminders     | P2       | server  | A person set a reminder on a task.                                                           | None                                                                                                                       |
| `api_key.created`               | api           | P2       | server  | A person made an API key.                                                                    | None                                                                                                                       |
| `settings.changed`              | settings      | P3       | client  | A person changed a setting.                                                                  | `setting` (`appearance`, `theme_family`, `spell_check`, `daily_notes`, `templates`, `notifications`, `analytics`, `other`) |
| `ui.view_changed`               | navigation    | P3       | client  | A person opened another main view.                                                           | `view` (`notes`, `tasks`, `daily`, `search`, `trash`, `settings`)                                                          |

<!-- analytics-events:end -->
