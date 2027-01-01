# Monitor the server

Look at the health and the logs of your server, and send its numbers and errors to
your own tools. Run all commands in the `tidynotebook` folder.

## Is the app healthy?

```bash
docker compose ps
```

The app must say **healthy**. You can also let a monitoring service open one of
these addresses. A good answer has the status 200.

| Address             | What it checks                                                                |
| ------------------- | ----------------------------------------------------------------------------- |
| `/ready`            | The app, its settings, the database and the storage. Use this one.            |
| `/health`           | The app runs. It does not check the database.                                 |
| `/health/reminders` | Reminders go out in time. It answers 503 when they are late or do not go out. |

```bash
curl http://localhost:3000/ready
```

The first two addresses answer at every host name, also at the IP address of the
server. The third one, and all other pages, answer only at the address in
`TIDYNOTEBOOK_ORIGIN`.

<details>
<summary>When does /health/reminders say that receipts fail?</summary>

A device can be offline, so one missing receipt is not a problem. The check fails
only when at least 3 notifications of the last hour, and at least half of them,
have no receipt or one that came after more than 5 minutes. They must belong to at
least 2 people, so a fault of only one person does not fail the check.

Lost and late receipts count together, and only for devices that confirmed a push
before. This rule has two limits. A fault in an hour in which only one person gets
reminders does not fail the check. A short stop of receipts does not fail it when
most notifications of the hour have a receipt.

</details>

<details>
<summary>Does a channel that does not exist any more fail /health/reminders?</summary>

Not for one or two people. The status 404 or 410 of a push subscription or a
different channel, such as ntfy, Gotify or a webhook, says that it does not exist
any more. The app turns that channel off.

The check fails when at least 3 people have such an answer in the last hour, and
they are at least half of all people with a delivery in that hour. Then the fault
is probably not in the channels. The alarm ends at the latest one hour after the
last such answers. A browser channel stays off until the person opens the app in
that browser. A different channel stays off until the person saves it again.

A different refusal, such as 401 or 403 for a wrong VAPID key, fails the check
for one delivery.

</details>

## Read the logs

```bash
docker compose logs app
```

Add `--follow` to see new lines when they arrive, and press
<kbd>Ctrl + C</kbd> to stop. The logs hold no note text, no passwords and
no content of a request. Docker keeps the last five files of 10 MB for each
service.

To see more or less, set `TIDYNOTEBOOK_LOG_LEVEL`. See
[Logs and errors](configuration.md#logs-and-errors).

## Collect metrics

The app can give its numbers to Prometheus or to another tool that reads the same
format. This needs a release after 0.38.40.

1. **Turn on a private port**

   Add this line to `.env`:

   ```dotenv
   TIDYNOTEBOOK_OPERATOR_PORT=9100
   ```

2. **Open the port only for the server itself**

   Make a file with the name `compose.override.yaml` next to `compose.yaml`:

   ```yaml
   services:
     app:
       ports:
         - '127.0.0.1:9100:9100'
   ```

   Anybody who reaches this port can read the metrics, so never open it to the
   internet.

3. **Start the app and look at the metrics**

   ```bash
   docker compose up -d
   curl http://localhost:9100/metrics
   ```

The metrics hold no names, no email addresses and no note text.

| Metric                                       | What it shows                                                                            |
| -------------------------------------------- | ---------------------------------------------------------------------------------------- |
| `tidynotebook_http_requests_total`           | Answered requests, by `route_group` and `status_class`. Errors of the server are `5xx`.  |
| `tidynotebook_http_request_duration_seconds` | The time to answer a request, by `route_group`. This is a histogram.                     |
| `tidynotebook_db_pool_connections`           | Open database connections, by `pool` and `state`. The state is `active` or `idle`.       |
| `tidynotebook_db_pool_max_connections`       | The most connections that each `pool` can have.                                          |
| `tidynotebook_db_pool_waiting`               | Requests that wait for a database connection, by `pool`.                                 |
| `tidynotebook_live_connections`              | Browsers with an open live connection.                                                   |
| `tidynotebook_reminder_queue_lag_seconds`    | The longest wait of a reminder in the last 15 minutes.                                   |
| `tidynotebook_reminder_queue_overdue`        | Reminders that are more than 2 minutes late, by `stage`. It is `schedule` or `delivery`. |

<details>
<summary>What if I run more than one copy of the app?</summary>

Each copy gives its own numbers, so collect all of them. The counters start at
zero after a restart. The two reminder metrics are for the whole server, so use
the highest value and not the sum. The app reads them once each minute.

</details>

## Send errors to Sentry

The app sends nothing to other services by default. To get errors, request times
and logs in your own Sentry project, add its address (the DSN) to `.env`:

```dotenv
TIDYNOTEBOOK_SENTRY_DSN=https://key@sentry.example.com/1
```

For errors in the browser, make a second project and add its address too. The
browser sends them to your server, and your server sends them on.

```dotenv
TIDYNOTEBOOK_SENTRY_WEB_DSN=https://key@sentry.example.com/2
```

Then start the app again. No report holds note text, an email address or an IP
address. The app sends at most 15 errors in one hour and 50 in one day.

To find the errors of one version, search for the tag `app_version`. It has the
same text that a person sees in the app, so you can copy it from a picture:

```text
app_version:"0.39.0+f42ca30f"
```

<details>
<summary>What do the release and the version in Sentry show?</summary>

| Value in Sentry            | Example                                         |
| -------------------------- | ----------------------------------------------- |
| `app_version` of a release | `0.39.0+f42ca30f`                               |
| `app_version` of `main`    | `0.39.0+main.f42ca30f`                          |
| Release                    | `core@` and the 40 characters of the Git commit |

Errors, request times, logs and metrics of the server have both values. An error
in the browser has the version of the open page, which can be older than the
server. If that version is missing or wrong, the tag is `unknown` and the error
has no release. The tag is `development` when you run the app from its source.

The official image sets these values. There is no setting for them.

</details>

<details>
<summary>Which requests have no trace?</summary>

The app never traces requests that come very often: the health checks, the sync
requests, the session check at `/api/auth/get-session`, the event intake at
`/api/ingest`, and static files. The metrics show the same information.

</details>

## Turn off a feature quickly

You can turn off some features while the app runs, for example when many false
accounts arrive. This needs a release after 0.38.40. The first command shows all
features and their state:

```bash
docker compose exec app /app/entrypoint.sh features
docker compose exec app /app/entrypoint.sh features off sign-up --reason "Too many false accounts"
docker compose exec app /app/entrypoint.sh features restore sign-up --reason "The attack stopped"
```

| Feature             | What happens when it is off                                                                                  |
| ------------------- | ------------------------------------------------------------------------------------------------------------ |
| `sign-up`           | Nobody can make an account without an invitation.                                                            |
| `sign-up-turnstile` | People can sign up without the Turnstile check. Use this when Cloudflare has a problem, and restore it soon. |
| `product-analytics` | The app sends no analytics events, and deletes the events that wait.                                         |
| `archive-intake`    | An import uses the older method.                                                                             |
| `archive-cleanup`   | The app does not clean up imports that nobody finished.                                                      |

A change starts after about 5 seconds. You cannot turn on a feature that your
settings do not permit.

<details>
<summary>Good to know about this command</summary>

- The page **Users** in the app still shows your own choice for the sign-up while
  the feature is off. The command shows what applies.
- The reason of `off` goes into the database and the logs. Do not write private
  data in it.
- Each change writes a `feature.switched` line to the log. If the app cannot read
  the features, it writes `feature.read_failed` and keeps the last state that it
  knows. An app that just started uses your settings until it can read them.

</details>

## Stop the server

```bash
docker compose down
```

The app first finishes the open requests, then it stops. To change how long it
waits, see [Stop the server](configuration.md#stop-the-server).

## When the server stops answering

If one step of work holds the app, it cannot answer requests. The app watches for
this itself:

- After 10 seconds, it writes a `process.stalled` line to the log. The line names the
  place in the code, and it holds no note text.
- After 120 seconds, it writes `process.stall_ended` with the outcome `stopped` and ends
  itself. Docker then starts it again. The exit code is 137. It is 70 when you start Node
  as the first process of a container of your own.
- If the app answers again before that, the outcome is `recovered`.
- If `recovered` follows `stopped`, the app answered again before its end and continues.
- If the app cannot end itself, the outcome is `stop_failed`, and the app tries again
  and writes the line again, at least every 5 minutes. Restart the container. This can
  occur only when Node is the first process of the container.

You can set a shorter time with `TIDYNOTEBOOK_STALL_LIMIT_MS`. Before you do this, look in
the log for `process.stall_ended` lines with the outcome `recovered`. Each one is a
correct step that held the app, and `durationMs` is its length. Keep the limit well above
the longest one. If the limit is too short, the app can end itself again and again during
correct work. With a small share of a processor, a correct step takes much longer.

Set the limit to `0` before you examine an app that does not answer with a debugger. A
debugger that you open before the app stops answering also stops the watch. A debugger
that you open later does not.

To turn off the restart, set `0`. See [Stop the server](configuration.md#stop-the-server).
