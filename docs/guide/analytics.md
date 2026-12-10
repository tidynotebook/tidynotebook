# Product analytics

This page is for the person who runs the server. It lists the usage events
that the server can send to an analytics service.

Product analytics is off by default. A self-hosted installation sends no usage
data to anyone. Nothing leaves the server until its operator turns it on.

## What an event holds

An event names an action, such as `task.created`, and a few fixed values.
An event never holds the text of a note or a task, a title, a file name, an
email address or a network address. Each property is a fixed choice, true or
false, or a bounded number. A count of notes or results and a file size are
sent as a range. The seats of a subscription are sent as an exact number,
because the bill holds that number.

Each event has a priority and an owner. The owner is the code that sends the
event and answers for its meaning: `core`, `web` or `billing`.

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
3. The `posthog` sink is the sink of the hosted service, and it sends only
   to PostHog Cloud EU. It runs only when `NOTESAPP_ANALYTICS_HOSTED=true`, which only the
   hosted service sets, and when `NOTESAPP_ANALYTICS_HOSTED_ORIGIN` is an
   origin that the deployment serves. A self-hosted server stops at startup when it names
   this sink. The hosted service
   adds `docker/compose.analytics-posthog.yaml` and puts the project API key
   in the file `analytics_posthog_key`.
   Optional: set `NOTESAPP_ANALYTICS_ENVIRONMENT` to a name such as
   `staging`. The PostHog sink adds it to each event as the property
   `environment`, so one project can keep two deployments apart.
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
server checks both before it sends an event. For `checkout.opened`, the
checkout request goes to the billing service, so billing checks both
headers on that request and does not send the event when either is set.

## Find the events of one account

An event names its account by a pseudonym, never by the account id. The
pseudonym is the HMAC-SHA256 of `account:` and the account id, with the
pseudonym key, in base64url. The analytics service shows it as the distinct
id. To find the events of one account, get its pseudonym inside the
application container:

```bash
docker compose exec app node server/dist/cli/analytics-pseudonym.js --account 00000000-0000-4000-8000-000000000000
```

The command reads the pseudonym key and does not open the database. It cannot
turn a pseudonym back into an account. A new pseudonym key gives each account
a new pseudonym, so events from before a key change have the old one.

The server log names the account id itself as `account.id`, and an error
report names it as the user id. Search them with the account id.

## Events

The source `billing` is the hosted billing service. A self-hosted
installation does not send these events.

<!-- analytics-events:start -->
<!-- Made from the catalog. To update it, run
     node -e "import('./packages/core/src/analytics/docs-table.ts').then((m) => console.log(m.analyticsEventTable()))"
     and replace the table. A unit test compares the two. -->

| Event                           | Feature       | Priority | Source  | Owner   | Meaning                                                                                                                                     | Properties                                                                                                                 |
| ------------------------------- | ------------- | -------- | ------- | ------- | ------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------- |
| `account.signed_up`             | account       | P0       | server  | core    | A new account was made: an open sign-up proved its address, or an invited person registered.                                                | `method` (`open`, `invitation`)                                                                                            |
| `trial.started`                 | billing       | P0       | server  | core    | A new account started a timed trial.                                                                                                        | None                                                                                                                       |
| `trial.ended`                   | billing       | P0       | server  | core    | A timed trial ended. `converted` is true only when a billing write ended it and the account stays active.                                   | `converted` (true or false); `cause` (`expired`, `billing`, `operator`, `administrator`)                                   |
| `subscription.started`          | billing       | P0       | billing | billing | A paid subscription became active for the first time.                                                                                       | `plan` (`standard`, `pro`); `interval` (`month`, `year`); `seats` (1 to 10000)                                             |
| `subscription.renewed`          | billing       | P0       | billing | billing | A recurring payment of a subscription completed.                                                                                            | `plan` (`standard`, `pro`); `interval` (`month`, `year`); `seats` (1 to 10000)                                             |
| `subscription.plan_changed`     | billing       | P0       | billing | billing | A subscription changed its plan, interval or seats.                                                                                         | `from_plan` (`standard`, `pro`); `to_plan` (`standard`, `pro`); `interval` (`month`, `year`); `seats` (1 to 10000)         |
| `subscription.cancel_scheduled` | billing       | P0       | billing | billing | The billing owner scheduled a cancellation.                                                                                                 | `plan` (`standard`, `pro`)                                                                                                 |
| `subscription.ended`            | billing       | P0       | billing | billing | A subscription stopped covering its accounts.                                                                                               | `plan` (`standard`, `pro`); `cause` (`canceled`, `payment_failed`, `other`)                                                |
| `subscription.payment_failed`   | billing       | P0       | billing | billing | A payment of a subscription failed.                                                                                                         | `plan` (`standard`, `pro`)                                                                                                 |
| `checkout.opened`               | billing       | P1       | billing | billing | The billing service opened a checkout for a person. Billing does not send it when the browser sends Do Not Track or Global Privacy Control. | `plan` (`standard`, `pro`); `interval` (`month`, `year`)                                                                   |
| `account.active`                | account       | P1       | server  | core    | The first authenticated request of an account on one UTC day. DAU and MAU count this event.                                                 | `client` (`web`, `mcp`, `api`)                                                                                             |
| `account.signed_in`             | account       | P1       | server  | core    | A person signed in.                                                                                                                         | None                                                                                                                       |
| `note.created`                  | notes         | P1       | server  | core    | A person made a note. The welcome note of a new workspace does not count.                                                                   | `origin` (`editor`, `mcp`, `api`)                                                                                          |
| `note.trashed`                  | notes         | P1       | server  | core    | A person moved a note to Trash.                                                                                                             | `client` (`web`, `mcp`, `api`)                                                                                             |
| `task.created`                  | tasks         | P1       | server  | core    | A person made a task.                                                                                                                       | `client` (`web`, `mcp`, `api`); `has_due` (true or false); `has_assignee` (true or false)                                  |
| `task.completed`                | tasks         | P1       | server  | core    | A person completed a task.                                                                                                                  | `client` (`web`, `mcp`, `api`)                                                                                             |
| `workspace.created`             | workspaces    | P1       | server  | core    | A person made a workspace.                                                                                                                  | None                                                                                                                       |
| `workspace.member_invited`      | workspaces    | P1       | server  | core    | A person invited someone to a workspace.                                                                                                    | `role` (`admin`, `editor`, `viewer`)                                                                                       |
| `workspace.member_joined`       | workspaces    | P1       | server  | core    | A person joined a workspace.                                                                                                                | `role` (`admin`, `editor`, `viewer`)                                                                                       |
| `note.published`                | publishing    | P1       | server  | core    | A person published a note as a link.                                                                                                        | `client` (`web`, `mcp`, `api`); `password` (true or false)                                                                 |
| `assistant.connected`           | assistants    | P1       | server  | core    | A person connected an assistant app.                                                                                                        | `provider` (`claude`, `chatgpt`, `other`)                                                                                  |
| `note.edited`                   | notes         | P2       | server  | core    | A person changed a note. At most one event per note each hour.                                                                              | `client` (`web`, `mcp`, `api`)                                                                                             |
| `assistant.tool_called`         | assistants    | P2       | server  | core    | A connected assistant called an MCP tool.                                                                                                   | `tool` (one of 23 fixed values); `outcome` (`ok`, `refused`, `failed`)                                                     |
| `search.performed`              | search        | P2       | client  | web     | A person searched the notes. The query is never sent.                                                                                       | `results` (`0`, `1`, `2-10`, `11-100`, `101+`)                                                                             |
| `daily_note.opened`             | daily_notes   | P2       | client  | web     | A person opened a daily note.                                                                                                               | None                                                                                                                       |
| `template.applied`              | templates     | P2       | client  | web     | A person made a note from a template.                                                                                                       | None                                                                                                                       |
| `history.restored`              | history       | P2       | server  | core    | A person restored an earlier version of a note.                                                                                             | None                                                                                                                       |
| `export.started`                | export_import | P2       | server  | core    | A person started an export.                                                                                                                 | `scope` (`note`, `workspace`)                                                                                              |
| `import.completed`              | export_import | P2       | server  | core    | An import completed.                                                                                                                        | `notes` (`0`, `1`, `2-10`, `11-100`, `101+`)                                                                               |
| `attachment.uploaded`           | attachments   | P2       | server  | core    | A person uploaded a file into a note.                                                                                                       | `kind` (`image`, `pdf`, `other`); `size` (`<100KB`, `<1MB`, `<10MB`, `10MB+`)                                              |
| `reminder.scheduled`            | reminders     | P2       | server  | core    | A person set a reminder on a task.                                                                                                          | None                                                                                                                       |
| `api_key.created`               | api           | P2       | server  | core    | A person made an API key.                                                                                                                   | None                                                                                                                       |
| `settings.changed`              | settings      | P3       | client  | web     | A person changed a setting.                                                                                                                 | `setting` (`appearance`, `theme_family`, `spell_check`, `daily_notes`, `templates`, `notifications`, `analytics`, `other`) |
| `ui.view_changed`               | navigation    | P3       | client  | web     | A person opened another main view.                                                                                                          | `view` (`notes`, `tasks`, `daily`, `search`, `trash`, `settings`)                                                          |

<!-- analytics-events:end -->
