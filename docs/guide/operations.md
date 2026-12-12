# Server operations

The reference for a
running installation: the proxy, mail, sign-up, account commands, object
storage, stops, limits and logs. Use [Self-hosting](self-hosting.md) for the
installation steps and [Configuration](configuration.md) for the full list of
settings.

Run each command on this page in the clone folder, where `docker-compose.yml`
is. A line that goes into `.env` is not a command. Open `.env` in a text
editor, set the line, and then run `docker compose up -d` to apply it.

## Behind a reverse proxy

A proxy ends HTTPS and sends each request to the application. The Compose file
has a proxy that you can turn on, as [Self-hosting](self-hosting.md#set-up-https)
states. You can use your own proxy instead. Three things belong to you.

**Pass the original `Host` header.** The application answers the host name of
each address it serves and refuses every other host. Caddy and Traefik pass the
header on their own. nginx passes it when you set it.

**Name the proxy.** A proxy replaces the address of the caller with its own
address. It states the original address in a forwarded header. Any caller that
reaches the listening port can write that header. So the application believes
it only from a proxy that you name in `NOTESAPP_TRUSTED_PROXIES`. The value is
empty by default, which believes no forwarded header at all. Name an IP
address, a range in CIDR form, or one of `loopback`, `linklocal` and
`uniquelocal`. Separate two entries with a comma. The attempt limits of the
setup screen and the sign-in screen count each client only when this value
names your proxy. Without it, every client behind the proxy shares one count.

A range such as `uniquelocal` covers every private address. Name a range only
when the proxy is the one caller that reaches the listening port. Keep
`NOTESAPP_BIND_HOST` on the loopback address. Prefer the address of the proxy
itself when you know it.

**Name the listening port when your address has one.** `NOTESAPP_ORIGIN` is
the public address, and `NOTESAPP_PORT` is the port that the server listens on.
The two differ when a proxy publishes the installation on another port. A
server that starts with a port in the origin and no `NOTESAPP_PORT` stops and
names the value to set. The Compose file and the image both set it already.

The application compresses its own files and its large answers, so a proxy
does not have to. A proxy that compresses too leaves those answers as they are.
The proxy must also pass WebSocket connections. See
[Live updates](#live-updates).

### Behind an edge network

A content delivery network in front of a platform does not stop a caller that
connects to the address of the platform directly. That caller skips every rule
of the edge, such as a firewall rule or a rate limit. Two settings close that
path.

**Make the edge prove each request.** Set a rule at the edge that adds the
`x-edge-proof` header with a long random secret to each request that it
forwards. Name the secret in `NOTESAPP_EDGE_PROOF_SECRETS`. The application
then refuses a request without that secret. The health and readiness
addresses still answer, so the platform can check a container. Without the
secret, the readiness address states only whether the server is ready, and
not which check fails. The application removes the header before any handler
or log reads it.

To change the secret, name the old and the new secret, separated by a comma.
Change the rule of the edge to the new secret. Then remove the old secret.

**Keep the operator API on the private network.** Name a second port in
`NOTESAPP_OPERATOR_PORT`. The operator API then answers only on that port, and
the main port gives it the answer of an unknown address. The operator port
answers no other operation, except the health and readiness checks, and takes
no edge proof. The server decides by the port that accepted the connection,
never by a header or a host name.

Do not publish the operator port. Route no public domain, tunnel or proxy to
it. Your other services name it on the private network of the platform, for
example `http://app.internal:3001`.

### The TLS profile

The Compose file has an optional Caddy service in the `tls` profile. It ends
HTTPS, gets the certificate on its own, passes the original `Host`, and adds
the forwarded headers. `docker/Caddyfile` is its whole configuration. A normal
`docker compose up` does not start it.
[Set up HTTPS](self-hosting.md#set-up-https) states how to turn it on. These
facts complete that step.

An installation with a separate address for published pages names that host in
`NOTESAPP_PUBLISHED_DOMAIN` too. The proxy then gets a certificate for each of
the two.

With no `NOTESAPP_DOMAIN`, the proxy answers `localhost` with a certificate
that it makes itself. This serves a check on your own machine and nothing
else, because no browser trusts that certificate.

To stop the profile, name the profile, so that the proxy stops as well:

```bash
docker compose --profile tls down
```

The proxy does not read the readiness answer of the application. With one
application container a stop is short. The proxy reports a failure until the
container serves again.

### Temporary access from a local network

Compose publishes the application on `127.0.0.1` only. For temporary access
from a trusted local network, publish it on all interfaces and use the
local-network address as the origin. Open `.env` in a text editor and set these
lines:

- `NOTESAPP_BIND_HOST=0.0.0.0`
- `NOTESAPP_ORIGIN=http://192.0.2.10:3000`

Replace the example address with the address of your host. Run only one
application listener on port 3000. The core functions, such as notes, attachments and
Save, work on plain HTTP. Some browser functions can be missing on plain HTTP,
for example the install of the service worker and the clipboard. Use
HTTPS for a permanent installation and for full offline behavior. One
installation serves HTTP or HTTPS, never both.

## Mail

A mail server sends invitations, the links of a sign-up, and the links of a
password reset. Without one, an invitation shows its link once, a person cannot
reset a password alone, and nobody can sign up without an invitation.

The easy way is the application. Open **Settings**, select **Manage accounts**,
and enter the values of your mail provider under **Mail**. Select **Save**,
then **Send a test message**. [Accounts and invitations](accounts.md#mail)
states each step. The server keeps the password sealed with a key that it
derives from `NOTESAPP_AUTH_SECRET`. When you change that secret, enter the
mail password again.

### Set the mail server in the environment

Use this way when you want the settings in files. The environment then wins,
and the accounts page shows the mail server and offers no change.

1. Open `.env` in a text editor and set these lines, as your mail provider
   gives them. Write each value as it is. Do not encode a character such as `@`
   or `:`.
   - `NOTESAPP_SMTP_HOST`: the host of the mail server, for example
     `smtp.example.com`.
   - `NOTESAPP_SMTP_PORT`: the port, usually `465` or `587`.
   - `NOTESAPP_SMTP_SECURITY`: `tls` for a port that starts with TLS, usually
     `465`. `starttls` for a port that upgrades the connection, usually `587`.
   - `NOTESAPP_SMTP_USERNAME`: the user name that signs in.
   - `NOTESAPP_MAIL_FROM`: the sender, for example
     `Tidy Notebook <no-reply@notes.example.com>`.
2. In the same file, add `docker/compose.mail.yaml` to the `COMPOSE_FILE` line,
   as `.env.example` shows.
3. Write the mail password to a file named `smtp_password` in your secrets
   folder. Use a text editor that you start with `sudo`. Then set the owner
   and the mode of the file. The application cannot read a file that belongs to
   another user.

   ```bash
   sudo chown 10001:10001 /etc/tidynotebook/secrets/smtp_password
   sudo chmod 600 /etc/tidynotebook/secrets/smtp_password
   ```

4. Start again with `docker compose up -d`.
5. Open **Settings**, select **Manage accounts**, and select
   **Send a test message** under **Mail**. A wrong value shows here, before a
   person waits for a link.

The server does not start when a value is missing or not valid. The message
names the value and never shows the password.

A mail relay with no sign-in has no user name and no password. Use one SMTP
address for it, for example `smtp://relay.internal:25`. Write the address to a
file named `smtp_url` in your secrets folder, and set its owner and mode as
above. Use `docker/compose.mail-url.yaml` in place of
`docker/compose.mail.yaml`. In the address, encode each reserved character of
the user name and the password, for example `@` as `%40`. Set the address or
the separate values, never both. The server does not start when it gets both.

### Make mail reach the inbox

A mailbox provider refuses or hides a message that the domain of the sender
does not vouch for. Before you open sign-up, publish these three records for
that domain, with the values that your mail provider gives:

- An SPF record that names the servers of the provider.
- A DKIM key, so that each message carries a signature of the domain.
- A DMARC policy, for example `p=quarantine`, so that a message that forges the
  domain goes nowhere.

Then select **Send a test message**, or invite an address of your own at a
large mailbox provider. Check that the message arrives in the inbox and not in
spam. Each message is plain text. It names the product and the host of the
installation. It states that a program wrote it, so a vacation responder does
not answer it.

## Open sign-up

By default, a person needs an invitation. An installation lets anybody sign up
only when it has a mail server and both legal documents. The accounts page
names each part that is missing. [Accounts and invitations](accounts.md#who-can-make-an-account)
states what the person sees. Do these steps in order.

1. **Mail.** Set up the mail server and the three domain records, as
   [Mail](#mail) states.
2. **Published pages.** This step is optional. Without it, published pages show
   on the address of the application. To show them on a second host name, for
   example `pages.example.net`, point that name at this server. In `.env`, set
   `NOTESAPP_PUBLISHED_ORIGIN` to the address of that host name, with the
   scheme of `NOTESAPP_ORIGIN`. Use a host name that no other address uses. That
   address serves published pages and nothing else, and it sets no cookie. When
   a browser blocks a harmful page that a stranger published, the block stays
   on that address and does not block the application. With the `tls` profile,
   also set `NOTESAPP_PUBLISHED_DOMAIN` to the host name, so that the proxy gets
   a certificate for it.
3. **Legal documents.** Add the terms and the privacy notice on the accounts
   page, as [Accounts and invitations](accounts.md#legal-documents) states.
   Fill each blank of the template with the facts of your service: who runs it,
   the address to write to, the law that applies, and how long you keep backups
   and logs. Have a person who knows the law of your country read both. The
   server shows the texts at `/legal/terms` and `/legal/privacy`. Each account
   stores the versions that it accepted and when. When a version changes, each
   person accepts it again before the application opens. An installation with
   no documents asks for nothing.
4. **The proxy.** Name the proxy in `NOTESAPP_TRUSTED_PROXIES`, so that the
   attempt limits of sign-up and sign-in count each client on its own.
5. **Backups.** Check that the backup runs and that a restore works. See
   [Backup and restore](backup-and-restore.md).
6. **Turn it on.** Sign in as an administrator, open **Settings**, select
   **Manage accounts**, and select **Let anybody sign up**.

Then sign up yourself with a new address from a private window, open the link,
and sign in. Select **Forgot password** once, and check that the reset works.

### Keep the legal documents in files

You can name both documents in the environment instead of the accounts page.
The environment then wins, and the accounts page shows the documents and offers
no change. Name both documents or neither. Each document has a version and one
source: an address on another site, or a Markdown file that the server shows
itself.

To use files, do these steps:

1. Copy each template from the accounts page to `terms.md` and `privacy.md` in
   a folder outside the clone.
2. Fill each blank. The server refuses to start while a file still holds a
   blank.
3. Open `.env` in a text editor and set these lines. The version can be the
   date.
   - `NOTESAPP_LEGAL_DIR`: the folder of the two files.
   - `NOTESAPP_TERMS_VERSION`: the version of the terms.
   - `NOTESAPP_PRIVACY_VERSION`: the version of the privacy notice.
4. In the same file, add `docker/compose.legal.yaml` to the `COMPOSE_FILE`
   line.
5. Start again with `docker compose up -d`.

For an address on another site, set `NOTESAPP_TERMS_URL` and
`NOTESAPP_PRIVACY_URL` instead of the folder. A change to a file with the same
version reaches a person at the next start and asks nobody again. This suits a
fixed typo. A new version asks every person again. The settings are in
[Configuration](configuration.md#legal-documents).

To turn on open sign-up from the environment, set `NOTESAPP_REGISTRATION_POLICY`
to `open`. The mail server and both documents must then be in the environment
too.

## Account commands

An administrator invites people in the application. See
[Accounts and invitations](accounts.md#invitations). The commands below do the
same work from the server. Each one runs inside the application container.
Run them in the clone folder.

Each command can first print a Node.js warning about `localStorage`. The
warning is harmless.

### Invite a person

This command makes an invitation for one address. With a mail server, the
server mails the link to the address. Without one, the command prints the link
once. Send it to the person yourself.

```bash
docker compose exec app node server/dist/cli/invite-account.js --email person@example.com
```

To get the link also when the installation has a mail server, add
`--print-link`. The command then sends no mail and prints the link once:

```bash
docker compose exec app node server/dist/cli/invite-account.js --email person@example.com --print-link
```

The link lets anyone create the account, so treat it as a password. Copy it
from the terminal into a private message. Do not put it in a shell command, a
script, a session recording or the log of a job. The command refuses an
option that it does not know, so a misspelled flag never sends mail.

### Make an account an administrator

Use this command when no administrator can sign in any more. It makes the
account an administrator and enables it.

```bash
docker compose exec app node server/dist/cli/promote-account.js --email person@example.com
```

### Set a new password

Use this command when a person lost the password and cannot reset it by mail.
It asks for a new password twice, and does not show it. It then signs the
account out everywhere.

```bash
docker compose exec app node server/dist/cli/recover-account.js --email person@example.com
```

### Find the analytics events of an account

Use this command when product analytics is on and you must find the events of
one account. It prints the pseudonym that the analytics service shows as the
distinct id. See [Product analytics](analytics.md#find-the-events-of-one-account).

```bash
docker compose exec app node server/dist/cli/analytics-pseudonym.js --account 00000000-0000-4000-8000-000000000000
```

### Make the first account without a browser

The setup steps in [Self-hosting](self-hosting.md#create-the-first-account)
use this command. It fails when an account exists already. It asks for the
password on the terminal.

```bash
docker compose exec app node server/dist/cli/bootstrap.js --email you@example.com
```

Add `--name "Your name"` to set the name of the account. The default is Owner.

### Account settings

Open `.env` in a text editor to change these optional lines.
[Configuration](configuration.md#accounts) states each one.

- `NOTESAPP_ACCOUNT_LIMIT_BYTES`: the storage limit of a new account. An
  administrator changes the limit of one account in the application.
- `NOTESAPP_INVITATION_LIFETIME_HOURS`: how long a new invitation works.
- `NOTESAPP_PENDING_ACCOUNT_HOURS`: how long a sign-up waits for the person to
  open the link in its message. After that the server removes the sign-up.
- `NOTESAPP_SIGNUP_DIFFICULTY`: how hard the check of the browser is at a
  sign-up, from 8 to 28. Each step doubles the time that the browser takes. The
  check runs in the browser and sends nothing to another service.

### Proved address

A sign-in needs a proved address. The first account and an invited account
prove their address when they are made. So an installation that upgrades keeps
every account. When anybody can sign up, the server sends a link to the
address, and the account exists only after the person opens it.

### Password breach check

The server checks a new password against the range service of Have I Been
Pwned. It sends five characters of a digest of the password and never the
password. When the service does not answer, the server accepts the password and
writes a log event. Set `NOTESAPP_BREACH_CHECK` to `off` in `.env` for an
installation with no outbound network.

## Object storage

By default, the server keeps the images of the notes, an upload that waits for
its note, and an import that arrives in parts in the storage folder. One server
needs nothing more.

You can keep them in an S3 compatible store instead, such as Cloudflare R2,
MinIO or AWS S3. Use a store when more than one server runs the same
installation, because each server must read what another server wrote. The
object keys of the images are the paths in the storage folder, so you can move
an installation between the two by copying the files.

To use a store:

1. Make a bucket, and a key pair that can read, write, list and delete in it.
   Include `s3:ListBucketMultipartUploads` on the bucket. The server uses it
   to find unfinished uploads whose markers are missing. Do not make the
   bucket public. The server sends each image itself, so it
   gives no address of the store to a browser.
2. Write the access key ID to a file named `s3_access_key_id`, and the secret
   access key to a file named `s3_secret_access_key`, in your secrets folder.
   Use a text editor that you start with `sudo`. Then set the owner and the
   mode of both files:

   ```bash
   sudo chown 10001:10001 /etc/tidynotebook/secrets/s3_access_key_id /etc/tidynotebook/secrets/s3_secret_access_key
   sudo chmod 600 /etc/tidynotebook/secrets/s3_access_key_id /etc/tidynotebook/secrets/s3_secret_access_key
   ```

3. Open `.env` in a text editor and set `NOTESAPP_S3_BUCKET` and
   `NOTESAPP_S3_REGION`. For R2 or MinIO, also set `NOTESAPP_S3_ENDPOINT`. R2
   takes the region `auto`.
4. In the same file, add `docker/compose.s3.yaml` to the `COMPOSE_FILE` line.
5. Start again with `docker compose up -d`.

The settings are in [Configuration](configuration.md#object-storage). The
server still needs the storage folder, because it checks each upload and each
import there for the time of one request. The readiness check reports
`storage` as degraded when the store does not answer or does not take a write.
If the store denies `ListMultipartUploads`, readiness reports
`s3_list_multipart_uploads_permission`. To check the write, each server writes
and removes one small object under `probe/` at most once in ten minutes.

Each day, the server removes an upload that nobody finished and an import that
nobody completed, when they are older than one day. Each hourly archive
recovery run scans one page of up to 32 multipart sessions. The next run
continues from the saved position. Also add a lifecycle rule
to the bucket that aborts an incomplete multipart upload after one day. The
rule removes an upload that the server can no longer find, for example after a
stop in the middle of a start. R2, MinIO and AWS each have such a rule.

The backup command reads referenced images through the configured storage
adapter and includes them with the database in one encrypted archive. For S3,
pass the protected object storage settings file. Keep all writers stopped
until the backup finishes. See
[Back up an S3 installation](backup-and-restore.md#back-up-an-s3-installation).

## Migrate and serve as two steps

The entry point of the image takes one optional command. With no command, it
applies the migrations and then serves. A Compose installation needs no
command, and nothing changes for it.

A platform that runs more than one copy of the application can do the two
steps apart. Then only the migration step holds the migration secret.

- `migrate` applies the migrations with the migration role, and then the
  container stops. It reads `migration_database_url`,
  `runtime_database_password` and `auth_database_password`.
- `serve` starts the server with the restricted runtime role. It reads no
  migration setting, so a serving container needs no migration secret.

A platform that mounts no file, such as a platform that gives a service
variables only, sets each secret in a variable instead. `migrate` then reads
`NOTESAPP_MIGRATION_DATABASE_URL`, `NOTESAPP_RUNTIME_PASSWORD` and
`NOTESAPP_AUTH_PASSWORD`. `serve` reads `NOTESAPP_DATABASE_URL`,
`NOTESAPP_AUTH_DATABASE_URL`, `NOTESAPP_AUTH_SECRET`, and the other secrets that
you use. Each secret has a variable and a file. Set one of the two, never
both. [Configuration](configuration.md#the-migration) names each one.

Run `migrate` once for each new version. Do not run it in each serving
container. A serving container that starts before the migrations are complete
does not report ready, so the platform sends it no traffic. It reports ready
when the migrations are complete, with no restart.

Each serving replica can open up to 44 PostgreSQL connections. Four of
these slots are for import start locks, and two are for account
registration locks. A connection in these pools closes after one second
idle. One slot is for stopping timed-out export cursors.
Archive deletions renew their claims in PostgreSQL and return the database
connection before each storage operation.

During the schema migration, each database lock has a timeout of 250
milliseconds. You can set a PostgreSQL `statement_timeout` for schema
statements in the migration connection options. Core reads Markdown in
batches, without a fixed deadline. TCP keepalive detects a lost connection
and PostgreSQL stops the work on that session. A second
migration run retries its five-second wait for the session lock while
PostgreSQL responds. On a schema lock timeout or a deadlock, Core rolls
back the pending schema changes and retries them together. It makes up to
five attempts with a longer pause after each failed attempt. If the last
attempt fails, let active transactions finish, then run the migration again.
The error includes the PostgreSQL code.

Give the command after the path of the entry point. On a platform, set it as
the start command of the service, for example `/app/entrypoint.sh serve`. With
Compose, run the migration step like this:

```sh
docker compose run --rm app /app/entrypoint.sh migrate
```

## Health and readiness

`GET /health` reports that the process is alive. `GET /ready` checks the
configuration, the database connection, the storage access and the version of
the database schema. The container health check uses `/ready`. A failed
migration keeps the application not ready. To read the answer yourself, run
this command. It prints a short answer that starts with `{"status":"ok"` when
the server is ready.

```bash
curl http://127.0.0.1:3000/ready
```

`/api/health` and `/api/ready` give the same answers. The application itself
uses these two addresses.

The server answers the host name of each address it serves. A request that
names another host is refused. Your reverse proxy must pass the original `Host`
header to the application. See [Behind a reverse proxy](#behind-a-reverse-proxy).

The four health and readiness addresses answer any host, because a platform
such as Railway checks a container with a host name of its own. Their answers
hold no address and set no cookie.

Check the named installation with the readiness request above. For host disk
checks, use `tools/ops/check-host.sh --help` and pass the installation's actual
data, backup, and temporary paths. Use [Backup and restore](backup-and-restore.md)
to create or verify an archive. Record the target and check results without
secret values.

## Change an installation credential

Identify the installation, the credential, and each consumer. Check current
readiness and the secret file mode. Save the old secret in a protected recovery
file. Create the replacement in a new protected file.

For a database role, change the password with the database administration
procedure and prove that the role can make a new connection. For an operator
token, update its named consumers. Check the effect on sessions before an
authentication secret change. For a backup key, retain each old key for its
archives and verify a new archive with the replacement key.

Reload the named services. Check readiness and make a request that uses the
new credential from each consumer. Revoke the old credential after these
checks pass. If a password change or revoke has an uncertain result, read the
target state before retrying. Record the target, consumers, protected file
locations, check results, and revocation state without secret values.

## Stopping the server

`docker compose stop` and `docker compose down` send a stop signal to the
application. The server does not stop at once. It first reports that it is not
ready, so the reverse proxy in front of it sends new requests elsewhere. It
then closes its listener, completes the requests that are open, and closes its
database connections. A deadline ends the process when one request does not
complete, so a stop always finishes.

`NOTESAPP_SHUTDOWN_GRACE_MS` is the time between the report and the close of
the listener. Make it longer than the interval at which your proxy reads
readiness. Set it to 0 when no proxy is in front of the server.
`NOTESAPP_SHUTDOWN_DEADLINE_MS` is the whole time from the signal to a forced
end. `.env.example` holds both values.

A second stop signal changes nothing, because the server is already stopping.
The container health check accepts the readiness answer of a server that
stops, so a normal stop does not mark the container unhealthy. The Compose file
gives the container more time than the deadline, so Docker never ends a stop
that still runs.

To retire a named installation, verify its backup and record where it is kept.
In its Compose project, stop the specified service with `docker compose stop app`
and check its stopped state with `docker compose ps -a app`. Keep the database,
objects, backups, and credentials. Any permanent removal needs explicit scope.

## Uploads and imports

### Timing of requests and uploads

`NOTESAPP_REQUEST_TIMEOUT_MS` is the time that a whole request has to arrive.
It covers the body of an image upload. A large image over a slow link needs a
value well above a few seconds. Keep the default unless you know the speed of
every link that reaches the server.

`NOTESAPP_UPLOAD_IDLE_TIMEOUT_MS` is the longest gap between two parts of an
upload body. The server refuses an upload that stops for longer than this gap.
The person reads a message that asks for the image again. A large image that
keeps arriving is not refused, because this value measures the gap. It must be
shorter than `NOTESAPP_REQUEST_TIMEOUT_MS`. The server refuses to start when it
is not, and it names both values. `.env.example` holds both.

### Imports and exports

An import takes a zip file of up to 4 GiB. The browser sends it in parts of
50 MiB. So a proxy that refuses a large request body does not stop it. Each
part must arrive within `NOTESAPP_REQUEST_TIMEOUT_MS`. The parts wait in the
object store until the last one arrives.

One account has one open import. A new import removes an earlier one that did
not end. An import that fails removes its parts at once.

With the storage folder as the object store, the free space of the storage
volume matters:

- The server refuses a part when the free space, less 512 MiB, cannot hold it.
- While an import runs, the server keeps its zip file on the storage volume.
  It removes the file when the import ends.
- The server refuses an import when the free space, less 512 MiB and less the
  zip files of the imports that run now, cannot hold it.

An export writes no file on the server. It streams the zip file as it reads the
notes.

One account runs one import or export at a time. The server runs two at a time
for all accounts. A person who starts another one reads that the server is
busy, and tries again a minute later.

## Live updates

Each browser holds one WebSocket connection to the server. When another device
saves a change, the server sends a short notice on that connection, and the
browser reads the change in less than a second. A notice holds no note text.
The browser reads the change itself over HTTP, so a missed notice costs time
and never data. This needs no setting.

The proxy in front of the server must pass a WebSocket upgrade on the address
`/api/sync/notices` and keep the connection open. The Caddy service of the
`tls` profile does this with no change. For nginx, pass the `Upgrade` and
`Connection` headers and set a read timeout above one minute.

A browser that cannot hold the connection, for example behind a proxy that
refuses the upgrade, reads the changes on its own schedule, about every 15
seconds. No saved or queued work depends on the connection.

## Logs

To read the log of the application, run this command:

```bash
docker compose logs app
```

Each request log holds the request ID, the method, the address with secrets
removed, the status and the duration. It holds no header, cookie, credential,
request body, note text, search text or query value.

Every record also holds the context of its request or job, when it is known:

| Field         | What it holds                                                                  |
| ------------- | ------------------------------------------------------------------------------ |
| `requestId`   | The request ID.                                                                |
| `accountId`   | The identifier of the signed-in account. It is not the email address.          |
| `workspaceId` | The identifier of the workspace that the address names.                        |
| `operationId` | The name of the API operation.                                                 |
| `routeGroup`  | The group of the route, such as `api_read`, `sync`, `mcp`, `auth` or `health`. |
| `clientKind`  | How the caller connected: `web`, `api_key`, `mcp`, `operator` or `job`.        |
| `jobName`     | The name of the maintenance job that wrote the record.                         |
| `release`     | The source commit of the image.                                                |
| `traceId`     | The trace of the request, when a telemetry SDK is active.                      |

A field with a value of the wrong form is left out. The server replaces an
email address, a bearer token, a JSON web token or a long secret in any text
field with `[redacted]`.

A failed database query writes `database.query_failed` with the pool, the
kind of fault, such as `statement_timeout` or `lock_timeout`, and the first
keyword of the statement as `verb`, such as `select` or `commit`. It holds
no other SQL text. A failed connection checkout writes `database.checkout_failed`.

The client gives a write a deadline of at least 5 seconds. A write is a
`COMMIT`, an `INSERT`, `UPDATE`, `DELETE` or `MERGE`, or a call of a
`notesapp_` database function that is not `stable` in the schema. A workload
with a longer deadline keeps it. A query with a deadline cleanup, such as the
`COMMIT` of a held export cursor, keeps its short deadline. A read keeps its
deadline of about 1 second, and the server timeouts stay the same. PostgreSQL
cannot stop a write that waits for the disk, so a shorter wait would close a
connection that the server still uses. A `COMMIT` that succeeds after more
than 1 second writes the warning `database.commit_slow`, and another write
writes `database.write_slow`. Both have the pool, the verb and `durationMs`.
Many of these warnings tell you that the storage of the database is slow.

Each server process writes its usage sums to the database every 10 seconds.
All processes write the same row for the installation, so this write waits
up to 4.5 seconds for a lock, and its statement can run for 5 seconds. A
write that still stops at the lock wait writes `maintenance.retry` at `info`
with `job` `usage`. It keeps its sums, and the next write adds them. Any other
failure of the write writes `maintenance.failed` at `error`. The last write of
a process that stops has no next write, so any failure of it writes
`maintenance.failed`.

Both Compose services use the `json-file` driver with rotation.
`NOTESAPP_LOG_MAX_SIZE` and `NOTESAPP_LOG_MAX_FILE` in `.env` set the size of
one file and the number of files that are kept.

This release serves no metrics route. Watch the readiness result, the
container log, and the age of the newest backup archive.

## Telemetry

The server sends nothing to a telemetry service until you set
`NOTESAPP_SENTRY_DSN`. With a DSN, the server sends these items to that Sentry
project:

- Each internal server error, with the error type and the stack. The error
  message is removed, because it can hold note text.
- A share of the request traces, with the route, the duration and the
  database query statements. A statement with a literal value keeps only its
  first keyword. Health checks and other frequent requests send no trace.
- The log records at `info` level and above, with the context fields of
  [Logs](#logs). A successful request record stays in the container log only.
- Metrics: the duration of each request by route group, the counts of each
  connection pool, database faults, and the duration and failures of each
  maintenance job.
- A check-in of each hourly maintenance run.

No item holds a header, a cookie, a request body, a query value, an email
address, a client address, a tool argument or note text. A request is named
by its route template, such as `/api/workspaces/:workspaceId`, and never by
the path that the client sent. The user of an item is the account identifier
only.

The server errors and the browser reports use one error budget for the
whole installation: at most 15 errors in one hour and 90 in one day. Every
replica counts in the same budget, so more replicas do not send more errors.
A fault that never stops uses at most 2,790 errors in a month of 31 days,
which keeps more than 2,000 of the 5,000 errors of the free Sentry plan for
other projects. The container log keeps every error. If the shared counter
fails, each process counts alone with the same limits until the counter
works again. Each export has a 5-second deadline, and a stop ends within 2 seconds and drops the
exports that are still pending.

The server makes its own trace sampling decision. A trace header from a
client does not change it. These requests are never traced, because they
come often and their request metric shows all that a trace would show:

- the health and readiness probes;
- the sync feed poll, `GET /api/workspaces/{workspaceId}/sync/changes`;
- the sync notice stream and the sync protocol read;
- the session read, `/api/auth/get-session`;
- the event intake, `/api/ingest`;
- the static files, such as `/assets/` and `/sw.js`.

### Browser error reports

The browser sends no error report until you set `NOTESAPP_SENTRY_WEB_DSN`.
Use a Sentry project of its own for the browser, such as a JavaScript
project. With a DSN, a signed-in browser loads the error reporter after the
first paint and sends each uncaught error, and each error that a page
boundary shows, to `POST /api/ingest` of this server. The browser never
connects to Sentry. The server sends each report to the project of the DSN.

A report holds the error type, the stack, the page path as a template such
as `/w/:id/notes/:id`, the user agent, the release and the environment. The
user of a report is the account identifier only. A report holds no error
message, no query, no request body, no breadcrumb, no client address and no
note text. Do Not Track and Global Privacy Control do not stop the reports,
because a report is not tracking. State the reports in your privacy notice.

The browser reports count in the error budget of the server above, and one
account sends at most 10 reports in one day. One page sends at most 3 reports of one error
and 10 in all.

The release of a report is `core@` and the build commit. To resolve a stack
to the source, upload the hidden source maps of the image to the browser
project for that release before the image serves. The server does not serve
them. `tools/upload-source-maps.mjs` copies the maps out of an image and
uploads them with the Sentry CLI. It reads `SENTRY_AUTH_TOKEN`,
`AMD64_DIGEST`, `SOURCE_SHA`, and optionally `SENTRY_ORG`, `SENTRY_PROJECT`
and `SENTRY_URL`.

Sentry finds the map of each stack frame by a debug ID:

- The web build gives each script that has a map a debug ID. The ID is a
  UUID from the SHA-256 of the script, so the same build always gives the
  same IDs. The build writes the ID into the `debug_id` field of the map
  and into `web/dist/debug-ids.json`, beside the served directory, so the
  server never serves the manifest. The build does not change a script, so
  the first-screen budget does not change.
- The upload sends the scripts and the maps as the image holds them, with
  `--no-rewrite`. The Sentry CLI reads the debug ID of each script from its
  map, so the uploaded files are the served files.
- The server reads the manifest of its own build at the start. For each
  frame of a report whose file is a script of that manifest under
  `/assets/`, it adds a `sourcemap` image with the debug ID to the
  `debug_meta` of the report. The server drops each `debug_meta` that the
  browser sends. A frame of another file gets no image.

An image built before the manifest has no debug IDs. Sentry then matches a
frame to its map by the release and the path `~/assets/<file>` only.

### Reminder delivery diagnostics

The server commits the reminder schedule with the task write. When two
reminders of a task occurrence have the same time, for example an automatic
reminder at the due time and a reminder 0 minutes before it, the schedule
keeps one of them. A reminder that already sent its alert stays first, then an
absolute reminder. Each device gets one alert for each time. Workers claim
due deliveries with a 60-second lease. Each send has a 20-second timeout. A
worker can take over after a lease expires. The attempt log marks an unfinished
send as uncertain, because the provider might have received it.

A committed reminder can catch up for 12 hours after its due time. A newly set
reminder can be up to five minutes in the past. A temporary delivery failure
uses an increasing retry delay with random variation and honors a provider's
minimum delay. Provider retries stop after 12 attempts or when the next attempt
would fall outside the 12-hour window. Permanent delivery failures stop at
once. The delivery keeps its final state and reason for diagnosis.

Retries use the same delivery key. Each Web Push occurrence on a
subscription uses a stable Web Push `Topic` so the push service can replace
an earlier queued copy. The browser uses a stable tag to replace a matching
alert that is visible. A webhook receiver can use the `webhook-id` header to detect
retries. A provider that cannot detect duplicates can deliver twice after an
uncertain send.

Use a read-only database connection with operator access to inspect the
`notification_attempts` table. A row contains the delivery identifiers, attempt
number, scheduled time, dispatch start and finish times, outcome, and HTTP
status when the service returned one. Task text, subscription addresses, and
credentials are absent. A provider acceptance confirms the server handoff.
For Web Push, `notification_deliveries.received_at` records the receipt from
the browser after its service worker completes the display request. This
confirms the request to the device, which controls how and when it alerts the
person. Legacy service workers and other notification services can report
provider acceptance only.

After a subscription returns a receipt, the server can resend a later alert
once if Web Push accepts it and no receipt arrives within two minutes. The
resend must start within the 12-hour window. The service worker stores the
occurrence key in IndexedDB after the display request succeeds. A repeated push uses the
same tag and asks the browser to replace the alert without sound or vibration.
It returns the receipt again. The service worker keeps keys for 24 hours and
removes expired keys when it records a key. The attempt log and the health
event count the resend when the worker starts the provider request. If the HTTPS
connection closes before the request is sent, the worker can claim the resend
again. A valid
late receipt confirms delivery even after the delivery reached the dead letter
state. The receipt route limits requests per address and reuses recent receipt
results.

The `notifications.health` log event gives counts for late, failed and dead
letter deliveries, and accepted Web Push deliveries without a receipt. The
`/health/reminders` route gives an HTTP status for a monitor. It returns 503
for a reminder more than two minutes late, a missed schedule or dead letter in
the last hour, or at least three failed or uncertain attempts in 15 minutes.
The route also returns 503 if its most recent sample is more than 90 seconds
old. The response has no notification or account data.

The health event counts all Web Push handoffs without a receipt. The probe
returns 503 if a subscription that previously sent a receipt has a missing
receipt for a handoff from five minutes to one hour ago. This check applies
to current reminders and enabled channel revisions. The five-minute delay
gives the resend time to finish. The probe also returns 503 for one
hour after a receipt arrives more than five minutes after provider acceptance.
The `unknownReceiptGaps` count covers handoffs that lack a receipt and had
no proven receipt support at the time of the handoff.

The reminder planner removes attempt rows after seven days. Deleting a
delivery also removes its attempt rows. If a diagnostics write fails, the
reminder can still complete and its attempt record can be incomplete or absent.

The operator can read the total number of diagnostics write failures with
this query. The count can miss failures when its database write also fails.

```sql
SELECT CASE WHEN is_called THEN last_value ELSE 0 END AS failures
FROM notification_diagnostics_failures;
```
