# Configuration reference

Every setting of the server and of its Compose file. Start with
[Self-hosting](self-hosting.md). No setting is required.

## Where a setting lives

- **`.env`**, next to `compose.yaml`, holds your settings, one per line. The
  app reads every `TIDYNOTEBOOK_` setting of the file. Run `docker compose up -d`
  to apply a change.
- **`data/secrets`** holds the passwords and keys that the `init` service
  makes. The app sees the folder as `/secrets`.
- **The accounts page** of the app holds the mail server, the legal documents
  and who can make an account. A setting in `.env` wins over the page. See
  [Accounts and invitations](accounts.md).

A secret has a setting and a `_FILE` setting, for example
`TIDYNOTEBOOK_SMTP_PASSWORD` and `TIDYNOTEBOOK_SMTP_PASSWORD_FILE`. Set one of the two,
never both. To keep a secret out of `.env`, write it to a file in
`data/secrets`, give the file owner `10001:10001` and mode `0600`, and set the
`_FILE` setting to `/secrets/<file>`. The app runs as user 10001 and cannot
read a file of another owner.

An empty value is a value that is not set. A server that cannot use a value
does not start, and its log names the setting.

In versions up to 0.38.26, each setting started with `NOTESAPP_` in place of
`TIDYNOTEBOOK_`, for example `NOTESAPP_ORIGIN`. The app still reads an old
name when its new name is not set, and at each start its log names the old
settings that it found, never their values. When both names are set, the
`TIDYNOTEBOOK_` name wins. Rename each line of `.env` to remove the warning.
The settings that `docker-compose.yml` requires, such as
`TIDYNOTEBOOK_SECRETS_DIR`, must use the new name.

## The address of the installation

| Setting                           | What it does                                                                                                                                                                  |
| --------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `TIDYNOTEBOOK_ORIGIN`             | Required. The public address, with its scheme, for example `https://notes.example.com`. Cookies and every full address belong to it.                                          |
| `TIDYNOTEBOOK_ADDITIONAL_ORIGINS` | More addresses that reach this installation, separated by commas. Write each one in full, with the scheme of `TIDYNOTEBOOK_ORIGIN`. Empty serves `TIDYNOTEBOOK_ORIGIN` alone. |
| `TIDYNOTEBOOK_PUBLISHED_ORIGIN`   | A host name of its own that shows published pages and nothing else. Open sign-up does not need it. Empty shows published pages on `TIDYNOTEBOOK_ORIGIN`.                      |
| `TIDYNOTEBOOK_BIND_HOST`          | The address of the host where Compose publishes the application. Keep the loopback address behind a reverse proxy.                                                            |
| `TIDYNOTEBOOK_PORT`               | In `.env`, the port of the host where Compose publishes the application. Inside the container the server always uses port 3000. Without Compose, the server listens on it.    |
| `TIDYNOTEBOOK_TRUSTED_PROXIES`    | The proxies whose forwarded headers the server believes, separated by commas. Empty believes none. See [Behind a reverse proxy](operations.md#use-your-own-reverse-proxy).    |

`TIDYNOTEBOOK_TRUSTED_PROXIES` takes an address, a range in CIDR form, or one of
`loopback`, `linklocal` and `uniquelocal`.

## The edge gate

These settings are for an installation behind a content delivery network or
another edge proxy that can add a request header. They are off by default. See
[Behind an edge network](operations.md#behind-an-edge-network).

| Setting                                | What it does                                                                                                                                                                                     |
| -------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `TIDYNOTEBOOK_EDGE_PROOF_SECRETS`      | The secret that the edge sends in the `x-edge-proof` header. Name one secret, or two separated by a comma while a new secret replaces the old one. Each has 32 to 512 characters, with no space. |
| `TIDYNOTEBOOK_EDGE_PROOF_SECRETS_FILE` | The file that holds those secrets. Use it with Compose.                                                                                                                                          |
| `TIDYNOTEBOOK_OPERATOR_PORT`           | A second port, on the host of `TIDYNOTEBOOK_HOST`, that alone serves the operator API and the metrics. No public domain may route to it.                                                         |

With `TIDYNOTEBOOK_OPERATOR_PORT`, the main port answers the operator API as an
unknown address, and the operator port answers only the operator API, the
[metrics](operations.md#metrics) and the health and readiness checks.

Without Compose, an origin with a port needs `TIDYNOTEBOOK_PORT` to have the same
port.

## The HTTPS proxy

These settings apply when you start the Caddy proxy with
`docker compose --profile https up -d`.

| Setting               | What it does                                                                                                       |
| --------------------- | ------------------------------------------------------------------------------------------------------------------ |
| `TIDYNOTEBOOK_DOMAIN` | The domain that Caddy answers and gets a certificate for. Empty answers `localhost` with a certificate of its own. |

`TIDYNOTEBOOK_IMAGE` names the app image. Empty uses the release that
`compose.yaml` names. See [Releases and images](published-images.md).

## Repository checkout installations

These settings belong to `docker-compose.yml` of a repository checkout, which
the guide of release 0.38.22 and earlier describes. To move to `compose.yaml`,
see [Move a repository checkout to this layout](self-hosting.md#move-a-repository-checkout-to-this-layout).

| Setting                         | What it does                                                                                        |
| ------------------------------- | --------------------------------------------------------------------------------------------------- |
| `TIDYNOTEBOOK_DATABASE_DIR`     | The host directory of the database.                                                                 |
| `TIDYNOTEBOOK_STORAGE_DIR`      | The host directory of the images and files of the notes.                                            |
| `TIDYNOTEBOOK_SECRETS_DIR`      | The host directory of the secret files.                                                             |
| `POSTGRES_USER`                 | The administrator of the database.                                                                  |
| `POSTGRES_DB`                   | The name of the database.                                                                           |
| `COMPOSE_FILE`                  | The Compose files that `docker compose` reads. The files in `docker/` add mail, S3 and more.        |
| `TIDYNOTEBOOK_PUBLISHED_DOMAIN` | The host name of `TIDYNOTEBOOK_PUBLISHED_ORIGIN`, which the proxy of the `tls` profile answers too. |
| `TIDYNOTEBOOK_TLS_DIR`          | The host directory of the certificates of the `tls` profile.                                        |
| `TIDYNOTEBOOK_LEGAL_DIR`        | The host directory of `terms.md` and `privacy.md`, for `docker/compose.legal.yaml`.                 |

## Browser reminders

The app enables Web Push when all three values are present. It checks the
contact address and the key pair at startup.

| Setting                                    | Value                                                                                                                                                 |
| ------------------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------- |
| `TIDYNOTEBOOK_PUSH_VAPID_PUBLIC_KEY`       | The public key from `push_vapid_public_key`.                                                                                                          |
| `TIDYNOTEBOOK_PUSH_VAPID_PRIVATE_KEY_FILE` | The path to the private key in the container, for example `/secrets/push_vapid_private_key`. Or set the key in `TIDYNOTEBOOK_PUSH_VAPID_PRIVATE_KEY`. |
| `TIDYNOTEBOOK_PUSH_SUBJECT`                | A contact address for the operator, such as `mailto:admin@example.org` or an HTTPS contact page.                                                      |

To make the key pair, run
`sudo ~/tidynotebook-tools/tools/ops/create-secrets.sh --push-keys "$PWD"/data/secrets`
from a clone of the release, as [Backup and restore](backup-and-restore.md)
shows. It writes `push_vapid_private_key` and `push_vapid_public_key` with the
right owner, and never replaces a key.

## Reminder services

Reminder services use HTTPS. The installation must trust the server's
TLS certificate. To use a private Bark, Gotify, ntfy, or general webhook
server, set `TIDYNOTEBOOK_NOTIFY_PRIVATE_HOSTS` to its exact host name. Separate
multiple names with commas. The default is empty. Other services and Web Push
require public addresses. Tidy Notebook does not follow redirects.

When updating a rolling installation, run the migration before you switch
traffic. Each version sends reminders through the services that it supports.
After a rollback, settings for newer services stay saved and become available
when the installation returns to a version that supports them. If a sender is
unavailable, its reminders expire 12 hours after their scheduled time.

## Object storage

By default the server keeps the images of the notes, an upload that waits for
its note, and an import that arrives in parts in the storage directory. To use
an S3 compatible store instead, set these values. See
[Object storage](operations.md#object-storage).

| Setting                                   | What it does                                                                                                                      |
| ----------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------- |
| `TIDYNOTEBOOK_OBJECT_STORE`               | `filesystem`, the default, keeps everything in the storage directory. `s3` uses an S3 compatible store.                           |
| `TIDYNOTEBOOK_S3_BUCKET`                  | The bucket of the store.                                                                                                          |
| `TIDYNOTEBOOK_S3_REGION`                  | The region of the bucket, for example `auto` for Cloudflare R2 or `us-east-1` for AWS.                                            |
| `TIDYNOTEBOOK_S3_ENDPOINT`                | The address of the store, for example of R2 or of a MinIO server. Empty uses AWS itself.                                          |
| `TIDYNOTEBOOK_S3_ACCESS_KEY_ID`           | The access key ID. Or set the file below.                                                                                         |
| `TIDYNOTEBOOK_S3_ACCESS_KEY_ID_FILE`      | The file that holds the access key ID, for example `/secrets/s3_access_key_id`.                                                   |
| `TIDYNOTEBOOK_S3_SECRET_ACCESS_KEY`       | The secret access key. Or set the file below.                                                                                     |
| `TIDYNOTEBOOK_S3_SECRET_ACCESS_KEY_FILE`  | The file that holds the secret access key.                                                                                        |
| `TIDYNOTEBOOK_ARCHIVE_INTAKE_V2`          | `on` enables the new import retry behavior and is the default. `off` keeps import completion compatible with older replicas.      |
| `TIDYNOTEBOOK_ARCHIVE_INACTIVITY_CLEANUP` | `on` reclaims inactive archive uploads. Keep the default `off` until all replicas run the release that includes migration `0071`. |

For a multi-replica rollout to schema 71, set `TIDYNOTEBOOK_ARCHIVE_INTAKE_V2`
to `off` on each new replica. Set it to `on` after all replicas run the new
version. Single-replica installations can keep the default.

## Requests and limits

Without Compose, the first four settings in this table are required. Compose
gives each of them a default value.

| Setting                               | What it does                                                                                                                                             |
| ------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `TIDYNOTEBOOK_LOG_LEVEL`              | How much the server logs: `fatal`, `error`, `warn`, `info`, `debug` or `silent`.                                                                         |
| `TIDYNOTEBOOK_MAX_BODY_BYTES`         | The largest body of a request, in bytes. An image upload and a workspace import have bounds of their own, which this value does not change.              |
| `TIDYNOTEBOOK_MAX_HEADER_BYTES`       | The largest headers of one request, in bytes.                                                                                                            |
| `TIDYNOTEBOOK_REQUEST_TIMEOUT_MS`     | The time in which a whole request must arrive, in milliseconds. It includes the body of an upload on a slow link.                                        |
| `TIDYNOTEBOOK_UPLOAD_IDLE_TIMEOUT_MS` | The longest pause between two parts of an upload, in milliseconds. It must be shorter than the request timeout.                                          |
| `TIDYNOTEBOOK_RATE_LIMIT_WINDOW_S`    | The window of the attempt limit, in seconds. See the note below this table.                                                                              |
| `TIDYNOTEBOOK_RATE_LIMIT_MAX`         | How many attempts one client makes in one window.                                                                                                        |
| `TIDYNOTEBOOK_INGEST_RATE_LIMIT_MAX`  | How many batches of first-party client data, such as analytics events, one client address, and also one account, sends in one window. Compose gives 30.  |
| `TIDYNOTEBOOK_SESSION_MAX_AGE_S`      | How long a session that nobody uses lasts, in seconds. A browser that uses its session keeps it longer, so a person who works every day stays signed in. |

The attempt limit counts the attempts of one client at the screens and actions
that a stranger can reach, such as setup, sign-in and sign-up.

Each route below has a limit of its own. An empty value keeps
`TIDYNOTEBOOK_RATE_LIMIT_MAX` in `TIDYNOTEBOOK_RATE_LIMIT_WINDOW_S`, so an installation
that sets none keeps one limit. A public installation can set lower values for
sign-up, sign-in and password reset. Over a limit, the server answers 429.

| Setting                                           | What it does                                                                                                                                                                  |
| ------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `TIDYNOTEBOOK_SIGNUP_RATE_LIMIT_MAX`              | How many sign-ups, sign-up checks and verification links one client address, or one IPv6 /64 prefix, sends in one window.                                                     |
| `TIDYNOTEBOOK_SIGNUP_RATE_LIMIT_WINDOW_S`         | The window of the sign-up limit, in seconds.                                                                                                                                  |
| `TIDYNOTEBOOK_SIGNIN_RATE_LIMIT_MAX`              | How many sign-in attempts one client address makes in one window.                                                                                                             |
| `TIDYNOTEBOOK_SIGNIN_RATE_LIMIT_WINDOW_S`         | The window of the sign-in limit, in seconds.                                                                                                                                  |
| `TIDYNOTEBOOK_SIGNIN_ACCOUNT_RATE_LIMIT_MAX`      | How many sign-in attempts name one account address in one window, from all client addresses together. Empty sets no such limit.                                               |
| `TIDYNOTEBOOK_SIGNIN_ACCOUNT_RATE_LIMIT_WINDOW_S` | The window of the account sign-in limit, in seconds. It needs the maximum.                                                                                                    |
| `TIDYNOTEBOOK_PASSWORD_RESET_RATE_LIMIT_MAX`      | How many password reset requests one client address makes in one window.                                                                                                      |
| `TIDYNOTEBOOK_PASSWORD_RESET_RATE_LIMIT_WINDOW_S` | The window of the password reset limit, in seconds.                                                                                                                           |
| `TIDYNOTEBOOK_ADDRESS_MAIL_LIMIT_MAX`             | How many messages that a person with no session causes go to one address in one window: a verification link, a notice of a repeated sign-up and a password reset. Empty is 3. |
| `TIDYNOTEBOOK_ADDRESS_MAIL_LIMIT_WINDOW_S`        | The window of the mail limit of one address, in seconds. Empty is 3600.                                                                                                       |

## Stopping the server

| Setting                             | What it does                                                                                                                                                        |
| ----------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `TIDYNOTEBOOK_SHUTDOWN_GRACE_MS`    | The time between the moment the server says that it is not ready and the moment it stops taking requests, in milliseconds. `0` suits an installation with no proxy. |
| `TIDYNOTEBOOK_SHUTDOWN_DEADLINE_MS` | The whole time of a stop before the server ends at once, in milliseconds. It must be longer than the grace.                                                         |

See [Stop the server](operations.md#stop-the-server).

## Accounts

| Setting                                                   | What it does                                                                                                                                                                                                                                                                                      |
| --------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `TIDYNOTEBOOK_ACCOUNT_LIMIT_BYTES`                        | The storage limit that a new account starts with, in bytes. An administrator changes the limit of one account.                                                                                                                                                                                    |
| `TIDYNOTEBOOK_INVITATION_LIFETIME_HOURS`                  | How long a new invitation works, in hours.                                                                                                                                                                                                                                                        |
| `TIDYNOTEBOOK_PENDING_ACCOUNT_HOURS`                      | How long a sign-up waits for the person to open the link in its message, in hours.                                                                                                                                                                                                                |
| `TIDYNOTEBOOK_SIGNUP_DIFFICULTY`                          | How hard the check of the browser is at a sign-up, from 8 to 28. Each step doubles the time that it takes.                                                                                                                                                                                        |
| `TIDYNOTEBOOK_BREACH_CHECK`                               | `on` checks a new password against the range service of Have I Been Pwned. `off` suits a server with no outbound network.                                                                                                                                                                         |
| `TIDYNOTEBOOK_NEW_ACCOUNT_TEXT_LIMIT_BYTES`               | Optional initial text limit for new members. Empty means no extra limit.                                                                                                                                                                                                                          |
| `TIDYNOTEBOOK_NEW_ACCOUNT_PUBLISHED_TRANSFER_LIMIT_BYTES` | Optional initial published transfer limit for new members. Empty means no limit.                                                                                                                                                                                                                  |
| `TIDYNOTEBOOK_NEW_ACCOUNT_DOWNLOAD_LIMIT_BYTES`           | Optional initial download limit for new members. Empty means no limit.                                                                                                                                                                                                                            |
| `TIDYNOTEBOOK_NEW_ACCOUNT_PLAN_LIMITS`                    | Optional JSON limits for a managed account. Its members are `ownedWorkspaces`, `publishing` and `externalReminders`. On a managed account, the collaboration switch also controls live editing and existing member writes.                                                                        |
| `TIDYNOTEBOOK_NEW_ACCOUNT_TEAMS`                          | Initial team access for new members. Empty or `true` enables it. `false` disables it.                                                                                                                                                                                                             |
| `TIDYNOTEBOOK_NEW_ACCOUNT_COLLABORATION`                  | Initial collaboration access for new members. Empty or `true` enables it. `false` disables it.                                                                                                                                                                                                    |
| `TIDYNOTEBOOK_NEW_ACCOUNT_TRIAL_SECONDS`                  | Optional trial duration in whole seconds, at most 315360000. Empty grants no trial. Use active standing. A removal deadline must be later than the trial.                                                                                                                                         |
| `TIDYNOTEBOOK_NEW_ACCOUNT_STANDING`                       | `active` or `locked`, the standing that a new account starts with. Empty is `active`. See the note below this table.                                                                                                                                                                              |
| `TIDYNOTEBOOK_NEW_ACCOUNT_REMOVE_AFTER`                   | How long a new `locked` account lives before the daily run removes it, as a number of days and `d`, for example `30d`. It needs the standing `locked`, or an active timed trial. For a trial, this deadline starts at account creation and is applied when access expires. Empty sets no removal. |
| `TIDYNOTEBOOK_DISABLE_SCHEDULED_ACCOUNT_REMOVAL`          | Set to `true` to stop scheduled account removal and its warning emails in the database. The stop stays in effect across restarts and older server versions. People can still delete their own account.                                                                                            |
| `TIDYNOTEBOOK_REGISTRATION_POLICY`                        | Who can make an account: `invitation` or `open`. See the note below this table.                                                                                                                                                                                                                   |

A `locked` account signs in to one screen and can only export its notes, delete
itself, or open billing. The first account is always `active`.

A value in `TIDYNOTEBOOK_REGISTRATION_POLICY` wins over the accounts page, which
then offers no change. The server writes it at each start. The value `open`
needs a mail server and both legal documents in the environment too, or the
server does not start. Empty leaves the choice to an administrator, who keeps
the last policy that the environment named.

## The setup code

The setup code protects the first account of a new installation. The init
service of the one-file Compose setup writes it to `data/secrets/setup_code`.

| Setting                        | What it does                                                                      |
| ------------------------------ | --------------------------------------------------------------------------------- |
| `TIDYNOTEBOOK_SETUP_CODE`      | The one-time code that the setup screen asks for. 16 to 256 characters, no space. |
| `TIDYNOTEBOOK_SETUP_CODE_FILE` | The file that holds that code. Use it with Compose.                               |

While no account exists, the server prints the code once at each start. The
setup screen refuses a missing or wrong code. After the first account exists,
the server ignores the code. Empty in both means that the setup screen asks for
no code.

## The operator API

A service of the operator, such as a billing service, can read and set the
controls of an account with one secret. With no setting, the operator API is off
and the installation sends nothing anywhere.

| Setting                            | What it does                                                                                                             |
| ---------------------------------- | ------------------------------------------------------------------------------------------------------------------------ |
| `TIDYNOTEBOOK_OPERATOR_TOKEN`      | The one secret of the operator API. See the notes below this table.                                                      |
| `TIDYNOTEBOOK_OPERATOR_TOKEN_FILE` | The file that holds that secret. Use it with Compose.                                                                    |
| `TIDYNOTEBOOK_ACCOUNT_PORTAL_URL`  | The full address of the account portal, with no query, for example `https://billing.example.com`. Empty shows no portal. |
| `TIDYNOTEBOOK_HOSTED_PLAN_DISPLAY` | Optional. Shows the hosted plan display. Requires an account portal and defaults to off.                                 |

About `TIDYNOTEBOOK_OPERATOR_TOKEN`:

- It has at least 32 characters and no space.
- A service sends it as a bearer token to the operations under `/api/operator/`.
  These operations answer on any host name, so a service on a private network
  can reach them. Set `TIDYNOTEBOOK_OPERATOR_PORT` so that only a port on the
  private network reaches them.
- Set it here on a platform that mounts no file, or set the file instead.
- Empty in both turns the operator API off. Each of its operations then answers
  that it is off.

About `TIDYNOTEBOOK_ACCOUNT_PORTAL_URL`:

- The application calls the portal Billing. Every account opens it from the
  Billing section of Settings. A locked account opens it to unlock itself.
- The portal needs the operator API, so set its secret too, or the server does
  not start.
- A page or a message of the portal can send a person back to
  `/portal?path=<path>` of the application, for example
  `/portal?path=/account`. The application signs the person in first when
  needed, then opens that path of the portal. A path that the portal cannot take
  opens the root of the portal.
- The server adds a single-use token that works for 60 seconds. The portal gives
  the token back to the operator API to learn the account.

## Limits of each month

The server counts, for each calendar month in UTC, three things: the bytes that
the published pages send, the bytes that each account downloads, and each write
and read call to an S3 store.

An administrator or the operator API can give one account a published transfer
limit and a download limit. The settings below are caps for the whole
installation. Each cap holds until the first day of the next month. With no cap
and no limit of an account, the server refuses nothing.

A count stays in the memory of the server for at most 10 seconds. Two servers
can pass a cap by the traffic of 10 seconds.

| Setting                                     | What it does                                                                                                                                                                     |
| ------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `TIDYNOTEBOOK_PUBLISHED_TRANSFER_CAP_BYTES` | The most bytes that all published pages send in one month. Past it, each published link shows a page that says that the link opens nothing. Empty sets no cap.                   |
| `TIDYNOTEBOOK_DOWNLOAD_CAP_BYTES`           | The most bytes that all accounts download in one month. Past it, an export, an image and the first copy of the notes on a new device wait for the next month. Empty sets no cap. |
| `TIDYNOTEBOOK_OBJECT_WRITE_CAP`             | The most write calls to the S3 store in one month: a write, a copy, a part of an upload and a list. Past it, an image upload and a workspace import wait. Empty sets no cap.     |
| `TIDYNOTEBOOK_OBJECT_READ_CAP`              | The most read calls to the S3 store in one month. Past it, an image does not load, and a published page shows no image. Empty sets no cap.                                       |

The rest of the application still works past the download cap. The two object
caps hold an S3 store only, because the file store of the storage directory
makes no call.

## Mail

Every email has an HTML version and a plain text version. The product name
and installation address are the same in both. Set `TIDYNOTEBOOK_MAIL_SUPPORT_URL`
to a full HTTP or HTTPS support address to show it in each footer. The address
must have no user credentials and must contain no secret. It can be outside
the installation. Leave it empty to show: For help, contact your installation
administrator. This setting applies to both environment and application mail
settings. It does not change the sender or the reply address.

The mail server sends invitations, the links of a sign-up and the links of a
password reset. You can set it on the accounts page instead. A mail server in
the environment wins, and the page then offers no change. See
[Mail](operations.md#mail).

To name it in the environment, set these values.

| Setting                           | What it does                                                                                         |
| --------------------------------- | ---------------------------------------------------------------------------------------------------- |
| `TIDYNOTEBOOK_SMTP_HOST`          | The host name of the mail server, with no scheme and no port.                                        |
| `TIDYNOTEBOOK_SMTP_PORT`          | The port of the mail server.                                                                         |
| `TIDYNOTEBOOK_SMTP_SECURITY`      | `tls` speaks TLS from the start, `starttls` switches to TLS before the password, `none` uses no TLS. |
| `TIDYNOTEBOOK_SMTP_USERNAME`      | The user name of the mail server. This file requires it, and a user name needs a password.           |
| `TIDYNOTEBOOK_SMTP_PASSWORD`      | The password of the mail server.                                                                     |
| `TIDYNOTEBOOK_SMTP_PASSWORD_FILE` | The file that holds the password, for example `/secrets/smtp_password`.                              |
| `TIDYNOTEBOOK_MAIL_FROM`          | The sender, an address that the mail server lets you send from, with a name or without one.          |

A mail server that takes mail with no sign-in, such as a relay inside your
network, is named as one address instead. Use the fields or the address,
never both.

| Setting                      | What it does                                                           |
| ---------------------------- | ---------------------------------------------------------------------- |
| `TIDYNOTEBOOK_SMTP_URL`      | The mail server as one `smtp` or `smtps` address. It needs the sender. |
| `TIDYNOTEBOOK_SMTP_URL_FILE` | The file that holds that address.                                      |

## Legal documents

A public installation names its terms and its privacy notice. You can write both
on the accounts page instead. Documents in the environment win, and the page
then offers no change. Name both documents or neither. Each one has a version
and one source: an address on another site, or a Markdown file that the server
shows. See [Open sign-up](operations.md#open-sign-up).

| Setting                        | What it does                                                                         |
| ------------------------------ | ------------------------------------------------------------------------------------ |
| `TIDYNOTEBOOK_TERMS_URL`       | The address of the terms on another site.                                            |
| `TIDYNOTEBOOK_TERMS_FILE`      | The Markdown file of the terms that the server shows.                                |
| `TIDYNOTEBOOK_TERMS_VERSION`   | The version of the terms. A new version asks every person to accept the terms again. |
| `TIDYNOTEBOOK_PRIVACY_URL`     | The address of the privacy notice on another site.                                   |
| `TIDYNOTEBOOK_PRIVACY_FILE`    | The Markdown file of the privacy notice that the server shows.                       |
| `TIDYNOTEBOOK_PRIVACY_VERSION` | The version of the privacy notice.                                                   |

## Product analytics

Product analytics is off unless `TIDYNOTEBOOK_ANALYTICS` names a sink. With it
off, the server sends no usage event to anyone. See
[Product analytics](analytics.md) for the events and what they hold.

| Setting                                   | What it does                                                                                                                                                                                                                                                                                                                                                                          |
| ----------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `TIDYNOTEBOOK_ANALYTICS`                  | `off`, `log` or `posthog`. Empty is `off`. `log` writes each event to the server log. `posthog` sends the events to a PostHog project.                                                                                                                                                                                                                                                |
| `TIDYNOTEBOOK_ANALYTICS_ID_KEY`           | A secret of 32 to 512 characters. The server turns each account id into a keyed digest with it, so no account id leaves the server. Needed by every sink.                                                                                                                                                                                                                             |
| `TIDYNOTEBOOK_ANALYTICS_ID_KEY_FILE`      | The path to a file that holds the pseudonym key, in place of `TIDYNOTEBOOK_ANALYTICS_ID_KEY`.                                                                                                                                                                                                                                                                                         |
| `TIDYNOTEBOOK_ANALYTICS_HOSTED`           | `true` only on the hosted service. The PostHog sink needs it, and a self-hosted server stops at startup when it names that sink without it.                                                                                                                                                                                                                                           |
| `TIDYNOTEBOOK_ANALYTICS_HOSTED_ORIGIN`    | The origin of the hosted service for the PostHog sink. It must be an origin that this deployment serves, such as `TIDYNOTEBOOK_ORIGIN`. The sink sends only to PostHog Cloud EU.                                                                                                                                                                                                      |
| `TIDYNOTEBOOK_ANALYTICS_ENVIRONMENT`      | Optional. A name such as `staging`, of 1 to 32 lowercase letters, digits and hyphens. It starts with a letter. The PostHog sink adds it to each event as the property `environment`, so one project can keep the events of two deployments apart. Empty adds nothing. Only the PostHog sink reads it: with that sink, a wrong value stops the server at start. Other sinks ignore it. |
| `TIDYNOTEBOOK_ANALYTICS_POSTHOG_KEY`      | The project API key of the PostHog project.                                                                                                                                                                                                                                                                                                                                           |
| `TIDYNOTEBOOK_ANALYTICS_POSTHOG_KEY_FILE` | The path to a file that holds the project API key, in place of `TIDYNOTEBOOK_ANALYTICS_POSTHOG_KEY`.                                                                                                                                                                                                                                                                                  |
| `TIDYNOTEBOOK_ANALYTICS_MIN_PRIORITY`     | `p0`, `p1`, `p2` or `p3`. The server drops events of a lower priority. Empty is `p2`.                                                                                                                                                                                                                                                                                                 |
| `TIDYNOTEBOOK_ANALYTICS_DISABLED_EVENTS`  | Event names, separated by commas, that the server never sends. An unknown name stops the server at start.                                                                                                                                                                                                                                                                             |

## Sign-up check

The Cloudflare Turnstile check of a sign-up is off by default. With it off,
the sign-up page loads nothing from Cloudflare. A public installation with open
registration can turn it on, so a script cannot use the mail budget of the
installation to stop real sign-ups. With the check on, the sign-up form shows
the widget, and the server sends its token and the client address to the
siteverify service of Cloudflare. The server refuses a sign-up without a token
that passes, and also when the service does not answer.

| Setting                                  | What it does                                                                                   |
| ---------------------------------------- | ---------------------------------------------------------------------------------------------- |
| `TIDYNOTEBOOK_SIGNUP_TURNSTILE`          | `on` or `off`. Empty is `off`. `on` needs both keys, or the server does not start.             |
| `TIDYNOTEBOOK_TURNSTILE_SITE_KEY`        | The site key of the Turnstile widget, from the Cloudflare dashboard. The browser gets it.      |
| `TIDYNOTEBOOK_TURNSTILE_SECRET_KEY`      | The secret key of the Turnstile widget. Only the server reads it.                              |
| `TIDYNOTEBOOK_TURNSTILE_SECRET_KEY_FILE` | The path to a file that holds the secret key, in place of `TIDYNOTEBOOK_TURNSTILE_SECRET_KEY`. |

Add the host name of each served origin to the widget in the Cloudflare
dashboard. The content policy of the application then names
`https://challenges.cloudflare.com` for scripts and frames.

## Sign in with Google

The sign-in with Google is off by default. With both values set, the sign-in
page and the sign-up page show **Continue with Google**. To make the Google
OAuth client, see [Sign in with Google](google-sign-in.md). Its redirect URI is
`TIDYNOTEBOOK_ORIGIN` followed by `/api/auth/callback/google`.

| Setting                                  | What it does                                                                                                                                                    |
| ---------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `TIDYNOTEBOOK_GOOGLE_CLIENT_ID`          | The client ID of the Google OAuth client. It ends with `.apps.googleusercontent.com`. Empty is off.                                                             |
| `TIDYNOTEBOOK_GOOGLE_CLIENT_SECRET`      | The client secret of the same client. Only the server reads it. Set it with the client ID, or neither.                                                          |
| `TIDYNOTEBOOK_GOOGLE_CLIENT_SECRET_FILE` | The path to a file that holds the client secret, in place of `TIDYNOTEBOOK_GOOGLE_CLIENT_SECRET`.                                                               |
| `TIDYNOTEBOOK_GOOGLE_ACCOUNT_BUTTON`     | `true` also shows the account button of Google with the sign-in with Google. Empty or `false` is off. First add the origin under Authorized JavaScript origins. |

## Logs

| Setting                     | What it does                                                   |
| --------------------------- | -------------------------------------------------------------- |
| `TIDYNOTEBOOK_LOG_MAX_SIZE` | The size at which Docker starts a new log file of a container. |
| `TIDYNOTEBOOK_LOG_MAX_FILE` | How many log files of each container Docker keeps.             |

See [Health and logs](operations.md#health-and-logs).

## Telemetry

The server sends no telemetry by default. When `TIDYNOTEBOOK_SENTRY_DSN` holds a
value, the server loads the Sentry SDK and sends errors, request traces, log
records and metrics to that Sentry project. When `TIDYNOTEBOOK_SENTRY_WEB_DSN`
holds a value, the server takes the error reports of the browser and sends
them to that Sentry project. See [Telemetry](operations.md#telemetry).

| Setting                                  | What it does                                                                                                             |
| ---------------------------------------- | ------------------------------------------------------------------------------------------------------------------------ |
| `TIDYNOTEBOOK_SENTRY_DSN`                | The DSN of the Sentry project of the server. Leave it empty to send nothing.                                             |
| `TIDYNOTEBOOK_SENTRY_WEB_DSN`            | The DSN of the Sentry project of the browser error reports. Leave it empty to send no browser report.                    |
| `TIDYNOTEBOOK_SENTRY_ENVIRONMENT`        | The environment name of each item, such as `production`. It needs one of the two DSNs.                                   |
| `TIDYNOTEBOOK_SENTRY_TRACES_SAMPLE_RATE` | The share of request traces that the server keeps, from 0 to 1. The default is 0.05. It needs `TIDYNOTEBOOK_SENTRY_DSN`. |

## The migration

The `migrate` command of the image applies the migrations and stops. It reads
three secrets and no setting of the server. The `serve` command reads none of
them. See
[Run without Compose](operations.md#run-without-compose).

Each secret comes from its variable or from its file, never both. When neither
is set, the command reads the file that Compose puts in the container.

| Setting                                    | What it does                                                                              |
| ------------------------------------------ | ----------------------------------------------------------------------------------------- |
| `TIDYNOTEBOOK_MIGRATION_DATABASE_URL`      | The database address of the administrator or of the migration role.                       |
| `TIDYNOTEBOOK_MIGRATION_DATABASE_URL_FILE` | The file that holds that address. Empty reads `migration_database_url`.                   |
| `TIDYNOTEBOOK_RUNTIME_PASSWORD`            | The password that the migration gives `notesapp_app`, of at least 12 characters.          |
| `TIDYNOTEBOOK_RUNTIME_PASSWORD_FILE`       | The file that holds that password. Empty reads `runtime_database_password`.               |
| `TIDYNOTEBOOK_AUTH_PASSWORD`               | The password that the migration gives `notesapp_auth`. It must differ from the other one. |
| `TIDYNOTEBOOK_AUTH_PASSWORD_FILE`          | The file that holds that password. Empty reads `auth_database_password`.                  |

## Settings that the Compose file sets

Do not set these in `.env`. The Compose file and the image set them. They matter
only when you run the server without Compose.

| Setting                               | What it does                                                                           |
| ------------------------------------- | -------------------------------------------------------------------------------------- |
| `TIDYNOTEBOOK_HOST`                   | The address that the server listens on inside the container.                           |
| `TIDYNOTEBOOK_STORAGE_ROOT`           | The directory of the images and files of the notes inside the container.               |
| `TIDYNOTEBOOK_DATABASE_URL`           | The database address of the application.                                               |
| `TIDYNOTEBOOK_DATABASE_URL_FILE`      | The file that holds that address, from `runtime_database_url`.                         |
| `TIDYNOTEBOOK_AUTH_DATABASE_URL`      | The database address of the sign-in service, which must differ from the address above. |
| `TIDYNOTEBOOK_AUTH_DATABASE_URL_FILE` | The file that holds that address, from `auth_database_url`.                            |
| `TIDYNOTEBOOK_AUTH_SECRET`            | The secret that signs the sessions, from 32 to 512 characters.                         |
| `TIDYNOTEBOOK_AUTH_SECRET_FILE`       | The file that holds the secret, from `auth_secret`.                                    |

A value and its file are never set together. A server that finds both does not
start.

## MCP authorization

`TIDYNOTEBOOK_MCP_ORIGIN` turns on OAuth authorization for MCP clients. It names
the full origin that clients reach, with no path or query. It can be the
application origin or a separate host, but not the host of
`TIDYNOTEBOOK_PUBLISHED_ORIGIN`. Empty keeps every OAuth route off. Clients connect
to the origin followed by `/mcp` and register with OAuth dynamic client
registration. See [Connect an AI assistant](mcp.md).

`TIDYNOTEBOOK_OPENAI_APPS_CHALLENGE` is the optional token from the OpenAI plugin
portal. The server shows it at `/.well-known/openai-apps-challenge` on the MCP
host. Empty answers 404.
