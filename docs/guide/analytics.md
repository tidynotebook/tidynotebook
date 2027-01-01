# Product analytics

See which usage events your server can record, and turn them on. A server that you
run yourself records and sends nothing by default.

## What an event holds

An event names one action, such as `task.created`, and a few simple values, such
as "the task has a date". It never holds the text of a note or a task, a title, a
file name, an email address or an IP address. A number of notes or the size of a
file is only a range, such as `2-10`. Only the number of seats of a subscription
is exact.

One value comes from a link and not from a fixed list: `ref`. See [See which link brings sign-ups](#see-which-link-brings-sign-ups).

Each event has a priority:

- **P0:** business facts, such as a sign-up.
- **P1:** the main actions, and one event for each account that is active on a
  day.
- **P2:** other features.
- **P3:** small details that happen often.

## Turn it on

The app writes the events to its own log. Run these commands in the
`tidynotebook` folder.

1. **Make a key**

   The app uses this key to replace the ID of each account with a code. The events
   then do not show who did something.

   ```bash
   openssl rand -base64 48 | sudo tee data/secrets/analytics_id_key > /dev/null
   sudo chown 10001:10001 data/secrets/analytics_id_key
   sudo chmod 600 data/secrets/analytics_id_key
   ```

2. **Add these lines to `.env`**

   ```dotenv
   TIDYNOTEBOOK_ANALYTICS=log
   TIDYNOTEBOOK_ANALYTICS_ID_KEY_FILE=/secrets/analytics_id_key
   ```

3. **Start the app again**

   ```bash
   docker compose up -d
   ```

If other people use your server, tell them in your privacy notice. To record fewer
events, see [Analytics settings](configuration.md#analytics).

The setting `posthog` is only for the hosted service, and sends only to PostHog
Cloud EU. A server that you run yourself does not start with it.

## See which link brings sign-ups

When you post a link to your server, add a tag to it. Use a different tag for each
place:

```text
https://notes.example.com/signup?ref=hn
```

The event `account.signed_up` then has `ref` with the value `hn`. This works for a
sign-up by email, also when the person opens the message on a different device, and
for a sign-up with Google. A link to `/` or `/login` can have a tag too.

A tag has 1 to 32 letters, digits and hyphens, and starts with a letter. The app
changes capital letters to small letters, and a dot, a space or an underscore to a
hyphen. If the link has no `ref`, the app uses `utm_source`, which some websites add
to a link. With no correct tag, the sign-up continues and `ref` is `none`.

Name the place in a tag, and never a person. Do not make a different tag for each
person who gets a link. Anybody can change the tag in a link, so read the numbers
as an estimate.

## How a person can stop it

Each person can turn off their own events in **Settings**. The app also sends no
event when the browser sends Do Not Track or Global Privacy Control.

<details>
<summary>How do the events travel?</summary>

The browser sends its events only to your server, at `/api/ingest`. It does this
about every ten seconds, and when the page closes. The server checks each event
and each choice of the person again, and replaces the ID of the account.
`TIDYNOTEBOOK_INGEST_RATE_LIMIT_MAX` limits how often one browser can send.

For `checkout.opened`, the billing service checks Do Not Track and Global Privacy
Control itself.

</details>

## Which version sent an event

Each event of the server has `app_version`. Here it is the full Git commit, with 40
characters. A copy without a commit sends no `app_version`. In Sentry, `app_version` is
[the text that a person sees](operations.md#send-errors-to-sentry), such as
`0.39.0+f42ca30f`. The 8 characters at its end are the start of the same commit, so
you can compare the two.

## Find the events of one account

An event shows a code in place of the account. This command shows the code of one
account. Use the ID of the account.

```bash
docker compose exec app node server/dist/cli/analytics-pseudonym.js --account 00000000-0000-4000-8000-000000000000
```

Nobody can turn a code back into an account. If you change the key, each account
gets a new code, and old events keep the old one.

The usual log and the error reports show the ID of the account itself, as
`account.id` or as the user ID.

<details>
<summary>How is the code made?</summary>

It is the HMAC-SHA256 of `account:` and the account ID, with the key, written in
base64url. PostHog shows it as the distinct ID.

</details>

## Events

The source `billing` is the billing service of Tidy Notebook cloud, and the source
`site` is its public website. Your own server never sends those events. The owner is
the part of the code that sends the event.

<!-- analytics-events:start -->
<!-- Made from the catalog. To update it, run
     node -e "import('./packages/core/src/analytics/docs-table.ts').then((m) => console.log(m.analyticsEventTable()))"
     and replace the table. A unit test compares the two. -->

| Event                           | Feature       | Priority | Source  | Owner   | Meaning                                                                                                                                                                            | Properties                                                                                                                 |
| ------------------------------- | ------------- | -------- | ------- | ------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------- |
| `site.visited`                  | account       | P0       | site    | site    | A browser arrived on the public site from a link with a tag. The event names no person, so it counts visits and not people.                                                        | `ref` (the tag of a link)                                                                                                  |
| `account.signed_up`             | account       | P0       | server  | core    | A new account was made: an open sign-up proved its address, an invited person registered, or a person signed up with Google. `ref` is the tag of the link that brought the person. | `method` (`open`, `invitation`, `google`); `ref` (the tag of a link)                                                       |
| `trial.started`                 | billing       | P0       | server  | core    | A new account started a timed trial.                                                                                                                                               | None                                                                                                                       |
| `trial.ended`                   | billing       | P0       | server  | core    | A timed trial ended. `converted` is true only when a billing write ended it and the account stays active.                                                                          | `converted` (true or false); `cause` (`expired`, `billing`, `operator`, `administrator`)                                   |
| `subscription.started`          | billing       | P0       | billing | billing | A paid subscription became active for the first time.                                                                                                                              | `plan` (`standard`, `pro`); `interval` (`month`, `year`); `seats` (1 to 10000)                                             |
| `subscription.renewed`          | billing       | P0       | billing | billing | A recurring payment of a subscription completed.                                                                                                                                   | `plan` (`standard`, `pro`); `interval` (`month`, `year`); `seats` (1 to 10000)                                             |
| `subscription.plan_changed`     | billing       | P0       | billing | billing | A subscription changed its plan, interval or seats.                                                                                                                                | `from_plan` (`standard`, `pro`); `to_plan` (`standard`, `pro`); `interval` (`month`, `year`); `seats` (1 to 10000)         |
| `subscription.cancel_scheduled` | billing       | P0       | billing | billing | The billing owner scheduled a cancellation.                                                                                                                                        | `plan` (`standard`, `pro`)                                                                                                 |
| `subscription.ended`            | billing       | P0       | billing | billing | A subscription stopped covering its accounts.                                                                                                                                      | `plan` (`standard`, `pro`); `cause` (`canceled`, `payment_failed`, `other`)                                                |
| `subscription.payment_failed`   | billing       | P0       | billing | billing | A payment of a subscription failed.                                                                                                                                                | `plan` (`standard`, `pro`)                                                                                                 |
| `checkout.opened`               | billing       | P1       | billing | billing | The billing service opened a checkout for a person. Billing does not send it when the browser sends Do Not Track or Global Privacy Control.                                        | `plan` (`standard`, `pro`); `interval` (`month`, `year`)                                                                   |
| `account.active`                | account       | P1       | server  | core    | The first authenticated request of an account on one UTC day. DAU and MAU count this event.                                                                                        | `client` (`web`, `mcp`, `api`)                                                                                             |
| `account.signed_in`             | account       | P1       | server  | core    | A person signed in.                                                                                                                                                                | None                                                                                                                       |
| `note.created`                  | notes         | P1       | server  | core    | A person made a note. The welcome note of a new workspace does not count.                                                                                                          | `origin` (`editor`, `mcp`, `api`)                                                                                          |
| `note.trashed`                  | notes         | P1       | server  | core    | A person moved a note to Trash.                                                                                                                                                    | `client` (`web`, `mcp`, `api`)                                                                                             |
| `task.created`                  | tasks         | P1       | server  | core    | A person made a task.                                                                                                                                                              | `client` (`web`, `mcp`, `api`); `has_due` (true or false); `has_assignee` (true or false)                                  |
| `task.completed`                | tasks         | P1       | server  | core    | A person completed a task.                                                                                                                                                         | `client` (`web`, `mcp`, `api`)                                                                                             |
| `workspace.created`             | workspaces    | P1       | server  | core    | A person made a workspace.                                                                                                                                                         | None                                                                                                                       |
| `workspace.member_invited`      | workspaces    | P1       | server  | core    | A person invited someone to a workspace.                                                                                                                                           | `role` (`admin`, `editor`, `viewer`)                                                                                       |
| `workspace.member_joined`       | workspaces    | P1       | server  | core    | A person joined a workspace.                                                                                                                                                       | `role` (`admin`, `editor`, `viewer`)                                                                                       |
| `note.published`                | publishing    | P1       | server  | core    | A person published a note as a link.                                                                                                                                               | `client` (`web`, `mcp`, `api`); `password` (true or false)                                                                 |
| `assistant.connected`           | assistants    | P1       | server  | core    | A person connected an assistant app.                                                                                                                                               | `provider` (`claude`, `chatgpt`, `other`)                                                                                  |
| `note.edited`                   | notes         | P2       | server  | core    | A person changed a note. At most one event per note each hour.                                                                                                                     | `client` (`web`, `mcp`, `api`)                                                                                             |
| `assistant.tool_called`         | assistants    | P2       | server  | core    | A connected assistant called an MCP tool.                                                                                                                                          | `tool` (one of 25 fixed values); `outcome` (`ok`, `refused`, `failed`)                                                     |
| `search.performed`              | search        | P2       | client  | web     | A person searched the notes. The query is never sent.                                                                                                                              | `results` (`0`, `1`, `2-10`, `11-100`, `101+`)                                                                             |
| `daily_note.opened`             | daily_notes   | P2       | client  | web     | A person opened a daily note.                                                                                                                                                      | None                                                                                                                       |
| `template.applied`              | templates     | P2       | client  | web     | A person made a note from a template.                                                                                                                                              | None                                                                                                                       |
| `history.restored`              | history       | P2       | server  | core    | A person restored an earlier version of a note.                                                                                                                                    | None                                                                                                                       |
| `export.started`                | export_import | P2       | server  | core    | A person started an export.                                                                                                                                                        | `scope` (`note`, `workspace`)                                                                                              |
| `import.completed`              | export_import | P2       | server  | core    | An import completed.                                                                                                                                                               | `notes` (`0`, `1`, `2-10`, `11-100`, `101+`)                                                                               |
| `attachment.uploaded`           | attachments   | P2       | server  | core    | A person uploaded a file into a note.                                                                                                                                              | `kind` (`image`, `pdf`, `other`); `size` (`<100KB`, `<1MB`, `<10MB`, `10MB+`)                                              |
| `reminder.scheduled`            | reminders     | P2       | server  | core    | A person set a reminder on a task.                                                                                                                                                 | None                                                                                                                       |
| `api_key.created`               | api           | P2       | server  | core    | A person made an API key.                                                                                                                                                          | None                                                                                                                       |
| `settings.changed`              | settings      | P3       | client  | web     | A person changed a setting.                                                                                                                                                        | `setting` (`appearance`, `theme_family`, `spell_check`, `daily_notes`, `templates`, `notifications`, `analytics`, `other`) |
| `ui.view_changed`               | navigation    | P3       | client  | web     | A person opened another main view.                                                                                                                                                 | `view` (`notes`, `tasks`, `daily`, `search`, `trash`, `settings`)                                                          |

<!-- analytics-events:end -->
