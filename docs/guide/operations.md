# Server operations

Set up mail, open sign-up, S3 storage and your own proxy, and run the server day
to day. Start with [Self-hosting](self-hosting.md). [Configuration](configuration.md)
lists every setting.

Run each command in the folder of `compose.yaml`. To apply a change to `.env`,
run `docker compose up -d`.

## Use your own reverse proxy

The Compose file has an optional HTTPS proxy, as
[Set up HTTPS](self-hosting.md#set-up-https) states. To use your own proxy
instead, send each request to port 3000 of the app and do these three things:

- **Pass the original `Host` header.** The app refuses a host that is not in
  `TIDYNOTEBOOK_ORIGIN`. Caddy and Traefik pass it. nginx passes it when you set it.
- **Pass WebSocket connections** on `/api/sync/notices`, with a read timeout
  above one minute. Without them, devices sync about every 15 seconds instead
  of at once.
- **Name the proxy in `TIDYNOTEBOOK_TRUSTED_PROXIES`**, for example its IP address
  or `uniquelocal`. The app then believes its forwarded headers, and the
  sign-in limits count each client apart. Name a range only when the proxy is
  the only caller that reaches the port.

### Behind an edge network

A content delivery network does not stop a caller that connects to your server
directly. To close that path, make the edge add the `x-edge-proof` header with
a long random secret, and set the same secret in `TIDYNOTEBOOK_EDGE_PROOF_SECRETS`.
The app then refuses a request without it. To change the secret, name the old
and the new secret with a comma between them, change the edge, then remove the
old secret.

## Mail

Mail sends invitations, sign-up links and password reset links. Without mail,
an invitation shows its link once, and a person cannot reset a password alone.

The easy way is in the app: open **Settings**, select **Manage accounts**, and
fill in **Mail**. Then select **Send a test message**. See
[Accounts and invitations](accounts.md#mail).

To set mail in `.env` instead, add these lines. The app then shows the mail
server and offers no change.

```bash
TIDYNOTEBOOK_SMTP_HOST=smtp.example.com
TIDYNOTEBOOK_SMTP_PORT=465
TIDYNOTEBOOK_SMTP_SECURITY=tls
TIDYNOTEBOOK_SMTP_USERNAME=notes@example.com
TIDYNOTEBOOK_SMTP_PASSWORD=your-password
TIDYNOTEBOOK_MAIL_FROM=Tidy Notebook <notes@example.com>
```

Use `tls` for port 465 and `starttls` for port 587. To keep the password out of
`.env`, write it to `data/secrets/smtp_password` with `sudo`, then give it to
the app user and set `TIDYNOTEBOOK_SMTP_PASSWORD_FILE=/secrets/smtp_password`
instead of `TIDYNOTEBOOK_SMTP_PASSWORD`:

```bash
sudo chown 10001:10001 data/secrets/smtp_password
sudo chmod 600 data/secrets/smtp_password
```

Before you open sign-up, publish SPF, DKIM and DMARC records for the domain of
the sender, so that mail reaches the inbox and not spam.

## Open sign-up

By default, a person needs an invitation. To let anybody sign up:

1. Set up [mail](#mail) and the three domain records.
2. Add the terms and the privacy notice on the accounts page. See
   [Accounts and invitations](accounts.md#legal-documents).
3. Set up HTTPS and `TIDYNOTEBOOK_TRUSTED_PROXIES`.
4. Optional: show published pages on a host name of their own. Set
   `TIDYNOTEBOOK_PUBLISHED_ORIGIN`, for example `https://pages.example.net`, and
   point that name at the server. A harmful published page then cannot affect
   the app.
5. Check that your backups work.
6. Open **Settings**, select **Manage accounts**, and select
   **Let anybody sign up**.

Then sign up from a private window with a new address, and check the reset
link of **Forgot password**.

## Object storage

By default, images and uploads stay in `data/storage`. To keep them in an S3
compatible store, such as Cloudflare R2, MinIO or AWS S3, add these lines to
`.env`:

```bash
TIDYNOTEBOOK_OBJECT_STORE=s3
TIDYNOTEBOOK_S3_BUCKET=tidynotebook-images
TIDYNOTEBOOK_S3_REGION=auto
TIDYNOTEBOOK_S3_ENDPOINT=https://<account>.r2.cloudflarestorage.com
TIDYNOTEBOOK_S3_ACCESS_KEY_ID=your-key-id
TIDYNOTEBOOK_S3_SECRET_ACCESS_KEY=your-secret
```

Leave `TIDYNOTEBOOK_S3_ENDPOINT` empty for AWS. Keep the bucket private. The key
pair must read, write, list and delete in the bucket, including
`s3:ListBucketMultipartUploads`. Add a lifecycle rule that removes incomplete
multipart uploads after one day.

The app still uses `data/storage` for the time of one request. To move existing
images, copy the files of `data/storage` to the bucket with the same paths.

## Account commands

Each command runs in the app container. It can first print a harmless Node.js
warning about `localStorage`.

| Task                                       | Command                                                                                      |
| ------------------------------------------ | -------------------------------------------------------------------------------------------- |
| Invite a person                            | `docker compose exec app node server/dist/cli/invite-account.js --email person@example.com`  |
| Make an account an administrator           | `docker compose exec app node server/dist/cli/promote-account.js --email person@example.com` |
| Set a new password                         | `docker compose exec app node server/dist/cli/recover-account.js --email person@example.com` |
| Make the first account                     | `docker compose exec app node server/dist/cli/bootstrap.js --email you@example.com`          |
| Find the analytics pseudonym of an account | `docker compose exec app node server/dist/cli/analytics-pseudonym.js --account <account ID>` |

Without mail, the invite command prints the link once. Add `--print-link` to
get the link when the app has mail. Treat the link as a password.

## Turn a feature off without a restart

An operator can turn a feature off while the app runs. The settings of the app
still decide what is permitted, so a switch never turns on a feature that they
do not permit. With no argument, the command lists each feature, its setting,
its switch and the reason:

```sh
docker compose exec app /app/entrypoint.sh features
docker compose exec app /app/entrypoint.sh features off sign-up --reason "Too many false accounts"
docker compose exec app /app/entrypoint.sh features restore sign-up --reason "The attack stopped"
```

| Feature             | Effect when it is off                                                                                                  |
| ------------------- | ---------------------------------------------------------------------------------------------------------------------- |
| `sign-up`           | Nobody can make an account without an invitation. The list shows the policy that applies, also from the accounts page. |
| `sign-up-turnstile` | A sign-up works without the Turnstile check. Use it when Cloudflare has a fault, and restore the check soon.           |
| `product-analytics` | The app sends no analytics events, and it drops the events that wait.                                                  |
| `archive-intake`    | A new import uses the older path.                                                                                      |
| `archive-cleanup`   | The hourly cleanup leaves inactive archive uploads.                                                                    |

Each app process reads the switches every 5 seconds and writes a
`feature.switched` log line when one changes. If a read fails, the process
keeps the last known switches and writes `feature.read_failed`. A process that
starts and cannot read them uses the settings of the app until a read succeeds.

The accounts page still shows the stored choice for sign-up while the `sign-up`
switch is off. The list of the command shows what applies.

The reason of `off` goes into the database and the logs. The reason of
`restore` shows only in the output of the command. Put no private data in a
reason.

## Health and logs

`GET /ready` checks the settings, the database, the storage and the database
version. The container health check uses it. `GET /health` reports that the
process runs. `GET /health/reminders` answers 503 when reminders are late or
fail. A delivery receipt that a device does not send, or sends late, does not
count alone, because the device can be offline. It answers 503 for receipts
only when at least 3 pushes of the last hour, and at least half of the
monitored pushes, have no receipt or a late receipt.

```bash
curl http://localhost:3000/ready
docker compose logs app
```

The log holds no note text, header, cookie, password or request body. The
Compose file rotates the logs at 10 MB, and keeps five files.

## Metrics

Metrics are off by default. Set `TIDYNOTEBOOK_OPERATOR_PORT` to turn them on.
`GET /metrics` on that port then answers the Prometheus text format. The main
port does not answer it.

The metrics need no token, so let only your private network reach the port. No
metric holds an account, an address or note text.

| Metric                                       | What it shows                                                                          |
| -------------------------------------------- | -------------------------------------------------------------------------------------- |
| `tidynotebook_http_requests_total`           | Answered requests by `route_group` and `status_class`. Errors of the server are `5xx`. |
| `tidynotebook_http_request_duration_seconds` | A histogram of the time to answer a request, by `route_group`.                         |
| `tidynotebook_db_pool_connections`           | Open database connections by `pool` and `state` (`active` or `idle`).                  |
| `tidynotebook_db_pool_max_connections`       | The connection limit of each `pool`.                                                   |
| `tidynotebook_db_pool_waiting`               | Requests that wait for a connection of each `pool`.                                    |
| `tidynotebook_live_connections`              | Open live connections.                                                                 |
| `tidynotebook_reminder_queue_lag_seconds`    | The longest wait of a reminder for its first send, in the last 15 minutes.             |
| `tidynotebook_reminder_queue_overdue`        | Reminders that are more than 2 minutes late, by `stage` (`schedule` or `delivery`).    |

Each server process reports its own values, and its counters start again at
zero after a restart. Collect the metrics of each process. The two reminder
metrics are for the whole installation, so use their maximum and not their sum.
The server reads them once each minute.

## Telemetry

The server sends nothing to a telemetry service by default. Set
`TIDYNOTEBOOK_SENTRY_DSN` to send server errors, a share of request traces and
logs to a Sentry project. Set `TIDYNOTEBOOK_SENTRY_WEB_DSN` to send browser errors
through the server to a second project. No item holds note text, an email
address or a client address. The whole installation sends at most 15 errors in
one hour and 90 in one day.

The server never traces the requests that come often, because their request
metric shows the same: the health and readiness probes, the sync feed poll
(`GET /api/workspaces/{workspaceId}/sync/changes`), the sync notice stream and
protocol read, the session read (`/api/auth/get-session`), the event intake
(`/api/ingest`) and the static files.

## Stop the server

`docker compose down` stops the server. The app first reports that it is not
ready, finishes the open requests, and then stops. `TIDYNOTEBOOK_SHUTDOWN_GRACE_MS`
and `TIDYNOTEBOOK_SHUTDOWN_DEADLINE_MS` set the two times.

## Run without Compose

The image runs on any container platform. Its entry point takes one optional
command:

- `migrate` updates the database with the migration role, and stops.
- `serve` starts the server with the restricted role. It needs no migration
  secret.
- With no command, it migrates and then serves.

Run `migrate` once for each new version, then start the `serve` containers. A
`serve` container does not report ready until the database is up to date.

Each `serve` container opens at most 33 PostgreSQL connections, and its start
log states this number. Count them for each container when you set the
connection limit of the database.

A platform that mounts no file sets each secret as a variable. `migrate` reads
`TIDYNOTEBOOK_MIGRATION_DATABASE_URL`, `TIDYNOTEBOOK_RUNTIME_PASSWORD` and
`TIDYNOTEBOOK_AUTH_PASSWORD`. `serve` reads `TIDYNOTEBOOK_DATABASE_URL`,
`TIDYNOTEBOOK_AUTH_DATABASE_URL` and `TIDYNOTEBOOK_AUTH_SECRET`. Set a secret or its
`_FILE` variable, never both. [Configuration](configuration.md) lists the
other settings that the Compose file sets for you.

The operator API serves a billing service or another service of the operator.
Set `TIDYNOTEBOOK_OPERATOR_TOKEN` to turn it on, and `TIDYNOTEBOOK_OPERATOR_PORT` to
serve it on a private port only.
