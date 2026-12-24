# All server settings

See each setting of a Tidy Notebook server, what it does and its default value.
You do not need any of these to start.

## How to change a setting

1. **Add the setting to `.env`**

   The file is in the `tidynotebook` folder. Write one setting on each line, for
   example `TIDYNOTEBOOK_PORT=3001`. If the setting is there already, change that
   line.

2. **Start the app again**

   ```bash
   docker compose up -d
   ```

   If you [use your own domain](domain.md) with Caddy, add `--profile https` after
   `docker compose`.

If the app cannot use a value, it does not start, and the log names the setting:

```bash
docker compose logs app
```

An empty value is the same as no value.

## Keep a password out of .env

Each setting for a password or a key also has a form with `_FILE` at the end. It
holds the path of a file in place of the secret itself.

1. **Save the secret in a file**

   The first command waits for you. Paste the secret, press <kbd>Enter</kbd>, then
   <kbd>Ctrl + D</kbd>. The app runs as user 10001, so this user must own
   the file.

   ```bash
   sudo sh -c 'cat > data/secrets/smtp_password'
   sudo chown 10001:10001 data/secrets/smtp_password
   sudo chmod 600 data/secrets/smtp_password
   ```

2. **Name the file in `.env`**

   The app sees the folder `data/secrets` as `/secrets`.

   ```dotenv
   TIDYNOTEBOOK_SMTP_PASSWORD_FILE=/secrets/smtp_password
   ```

Use the setting or its `_FILE` form, not both.

## Address

| Setting                           | What it does                                                                                                                                          | Default                                                       |
| --------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------- |
| `TIDYNOTEBOOK_ORIGIN`             | The address that people type in the browser. The app refuses all other addresses. If you set it and later change the port, change both.               | `http://localhost:3000`, with the port of `TIDYNOTEBOOK_PORT` |
| `TIDYNOTEBOOK_PORT`               | The port on your server.                                                                                                                              | `3000`                                                        |
| `TIDYNOTEBOOK_BIND_HOST`          | Who can reach the port. Use `127.0.0.1` to permit only the server itself.                                                                             | `0.0.0.0`                                                     |
| `TIDYNOTEBOOK_DOMAIN`             | The domain that Caddy gets a certificate for, when you start with `--profile https`. See [Use your own domain](domain.md).                            | `localhost`                                                   |
| `TIDYNOTEBOOK_TRUSTED_PROXIES`    | The proxies that the app believes, separated by commas. Use an IP address, a range such as `10.0.0.0/8`, or `loopback`, `linklocal` or `uniquelocal`. |                                                               |
| `TIDYNOTEBOOK_ADDITIONAL_ORIGINS` | More addresses for the app, separated by commas. Write each one in full, with the same `http` or `https` as `TIDYNOTEBOOK_ORIGIN`.                    |                                                               |
| `TIDYNOTEBOOK_PUBLISHED_ORIGIN`   | An address of its own for published notes. See [Let anybody sign up](open-sign-up.md#give-published-notes-their-own-address).                         | the address of the app                                        |

## Email

You can also set up email in the app. If you set it here, the app shows the values,
but nobody can change them there. See [Set up email](email.md).

| Setting                         | What it does                                                                                                                                                               | Default                                             |
| ------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------- |
| `TIDYNOTEBOOK_SMTP_HOST`        | The name of your mail server.                                                                                                                                              |                                                     |
| `TIDYNOTEBOOK_SMTP_PORT`        | The port of your mail server.                                                                                                                                              |                                                     |
| `TIDYNOTEBOOK_SMTP_SECURITY`    | `tls` for port 465, `starttls` for port 587, or `none`.                                                                                                                    |                                                     |
| `TIDYNOTEBOOK_SMTP_USERNAME`    | The user name. It is necessary with `TIDYNOTEBOOK_SMTP_HOST`.                                                                                                              |                                                     |
| `TIDYNOTEBOOK_SMTP_PASSWORD`    | The password. Or use `TIDYNOTEBOOK_SMTP_PASSWORD_FILE`.                                                                                                                    |                                                     |
| `TIDYNOTEBOOK_SMTP_URL`         | The mail server as one address, for example `smtps://user:password@smtp.example.com:465`. Use it in place of the five settings above. Or use `TIDYNOTEBOOK_SMTP_URL_FILE`. |                                                     |
| `TIDYNOTEBOOK_MAIL_FROM`        | The sender that people see, for example `Tidy Notebook <notes@example.com>`.                                                                                               |                                                     |
| `TIDYNOTEBOOK_MAIL_SUPPORT_URL` | The web address of your help page. It shows at the end of each email and to a person whose account support locked.                                                         | a line that tells people to ask their administrator |

## Accounts

These are the values for new accounts. An administrator can change the limits of
one account in the app. See [Invite people](accounts.md).

| Setting                                  | What it does                                                                                                                                                                             | Default                     |
| ---------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------- |
| `TIDYNOTEBOOK_REGISTRATION_POLICY`       | Who can make an account: `invitation` or `open`. If you set it, nobody can change it in the app. `open` also needs a mail server and both [legal documents](#legal-documents) in `.env`. | the choice in the app       |
| `TIDYNOTEBOOK_INVITATION_LIFETIME_HOURS` | How many hours an invitation works.                                                                                                                                                      | `168`, which is 7 days      |
| `TIDYNOTEBOOK_ACCOUNT_LIMIT_BYTES`       | The storage of a new account, in bytes.                                                                                                                                                  | `5000000000`, which is 5 GB |
| `TIDYNOTEBOOK_BREACH_CHECK`              | `on` refuses a password that is on the public list of stolen passwords of Have I Been Pwned. Use `off` if the server cannot reach the internet.                                          | `on`                        |
| `TIDYNOTEBOOK_SESSION_MAX_AGE_S`         | How long a person stays signed in without using the app, in seconds.                                                                                                                     | `604800`, which is 7 days   |
| `TIDYNOTEBOOK_PENDING_ACCOUNT_HOURS`     | How many hours the link in a sign-up message works.                                                                                                                                      | `24`                        |
| `TIDYNOTEBOOK_SIGNUP_DIFFICULTY`         | How hard the browser must work at a sign-up, from 8 to 28. Each step doubles the time.                                                                                                   | `16`                        |

<details>
<summary>Settings for a service with plans and trials</summary>

These are for a server that sells accounts. Leave them empty on your own server.

| Setting                                                   | What it does                                                                                                                                                                                                                                                                                                                                                    | Default  |
| --------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------- |
| `TIDYNOTEBOOK_NEW_ACCOUNT_STANDING`                       | `active` or `locked`. A locked account can only export its notes, delete itself, or open billing. The first account is always active.                                                                                                                                                                                                                           | `active` |
| `TIDYNOTEBOOK_NEW_ACCOUNT_TRIAL_SECONDS`                  | The length of a trial, in seconds. At most 315360000. It needs an active standing.                                                                                                                                                                                                                                                                              | no trial |
| `TIDYNOTEBOOK_NEW_ACCOUNT_REMOVE_AFTER`                   | When the server removes a new account that is locked, or whose trial ended, for example `30d`. The time starts when the account is made, and must be longer than the trial.                                                                                                                                                                                     | never    |
| `TIDYNOTEBOOK_DISABLE_SCHEDULED_ACCOUNT_REMOVAL`          | `true` stops all automatic removal and its warning emails. This stays in the database, also after a restart or with an older release. People can still delete their own account.                                                                                                                                                                                |          |
| `TIDYNOTEBOOK_NEW_ACCOUNT_TEXT_LIMIT_BYTES`               | The most text of a new account, in bytes.                                                                                                                                                                                                                                                                                                                       | no limit |
| `TIDYNOTEBOOK_NEW_ACCOUNT_PUBLISHED_TRANSFER_LIMIT_BYTES` | The most that the published notes of a new account send in one month, in bytes.                                                                                                                                                                                                                                                                                 | no limit |
| `TIDYNOTEBOOK_NEW_ACCOUNT_DOWNLOAD_LIMIT_BYTES`           | The most that a new account downloads in one month, in bytes.                                                                                                                                                                                                                                                                                                   | no limit |
| `TIDYNOTEBOOK_NEW_ACCOUNT_TEAMS`                          | `false` turns off teams for new accounts.                                                                                                                                                                                                                                                                                                                       | `true`   |
| `TIDYNOTEBOOK_NEW_ACCOUNT_COLLABORATION`                  | `false` turns off work together with other people for new accounts.                                                                                                                                                                                                                                                                                             | `true`   |
| `TIDYNOTEBOOK_NEW_ACCOUNT_PLAN_LIMITS`                    | Limits in JSON, with `ownedWorkspaces`, `publishing` and `externalReminders`. With this setting, the collaboration setting also controls live editing and changes by members that exist. The server then also counts its email against the monthly limit of the mail service of tidynotebook.com, 50,000 messages, and keeps the last 10 % for password resets. |          |

</details>

## Legal documents

You can also write these in the app. Set both documents here, or neither. See
[Let anybody sign up](open-sign-up.md).

| Setting                        | What it does                                                                  | Default |
| ------------------------------ | ----------------------------------------------------------------------------- | ------- |
| `TIDYNOTEBOOK_TERMS_URL`       | The address of your terms on another site.                                    |         |
| `TIDYNOTEBOOK_TERMS_FILE`      | Or a Markdown file with your terms, for example `/secrets/terms.md`.          |         |
| `TIDYNOTEBOOK_TERMS_VERSION`   | The version of the terms. A new version asks all people to accept them again. |         |
| `TIDYNOTEBOOK_PRIVACY_URL`     | The address of your privacy notice on another site.                           |         |
| `TIDYNOTEBOOK_PRIVACY_FILE`    | Or a Markdown file with your privacy notice.                                  |         |
| `TIDYNOTEBOOK_PRIVACY_VERSION` | The version of the privacy notice.                                            |         |

## Sign in with Google

See [Sign in with Google](google-sign-in.md).

| Setting                              | What it does                                                                    | Default |
| ------------------------------------ | ------------------------------------------------------------------------------- | ------- |
| `TIDYNOTEBOOK_GOOGLE_CLIENT_ID`      | The client ID from Google. It ends with `.apps.googleusercontent.com`.          |         |
| `TIDYNOTEBOOK_GOOGLE_CLIENT_SECRET`  | The client secret from Google. Or use `TIDYNOTEBOOK_GOOGLE_CLIENT_SECRET_FILE`. |         |
| `TIDYNOTEBOOK_GOOGLE_ACCOUNT_BUTTON` | `true` shows the button with the name of the person.                            | `false` |

## Reminders

See [Turn on reminders](reminders.md).

| Setting                               | What it does                                                                                           | Default |
| ------------------------------------- | ------------------------------------------------------------------------------------------------------ | ------- |
| `TIDYNOTEBOOK_PUSH_VAPID_PUBLIC_KEY`  | The public key for browser notifications.                                                              |         |
| `TIDYNOTEBOOK_PUSH_VAPID_PRIVATE_KEY` | The private key. Or use `TIDYNOTEBOOK_PUSH_VAPID_PRIVATE_KEY_FILE`.                                    |         |
| `TIDYNOTEBOOK_PUSH_SUBJECT`           | Your contact address, for example `mailto:you@example.com`.                                            |         |
| `TIDYNOTEBOOK_NOTIFY_PRIVATE_HOSTS`   | The names of your own Bark, Gotify, ntfy or webhook servers on a private address, separated by commas. |         |

## AI agents

See [Let AI agents connect](turn-on-mcp.md).

| Setting                              | What it does                                                                                           | Default |
| ------------------------------------ | ------------------------------------------------------------------------------------------------------ | ------- |
| `TIDYNOTEBOOK_MCP_ORIGIN`            | The address for agents, without `/mcp`. It turns MCP on.                                               | off     |
| `TIDYNOTEBOOK_OPENAI_APPS_CHALLENGE` | A token from the plugin portal of OpenAI. The server shows it at `/.well-known/openai-apps-challenge`. |         |

## Images in S3

See [Store images in S3](object-storage.md).

| Setting                             | What it does                                                                           | Default      |
| ----------------------------------- | -------------------------------------------------------------------------------------- | ------------ |
| `TIDYNOTEBOOK_OBJECT_STORE`         | `filesystem` uses the folder `data/storage`. `s3` uses a bucket.                       | `filesystem` |
| `TIDYNOTEBOOK_S3_BUCKET`            | The name of the bucket.                                                                |              |
| `TIDYNOTEBOOK_S3_REGION`            | The region of the bucket, for example `auto` for Cloudflare R2 or `us-east-1` for AWS. |              |
| `TIDYNOTEBOOK_S3_ENDPOINT`          | The address of the store. Leave it empty for AWS.                                      |              |
| `TIDYNOTEBOOK_S3_ACCESS_KEY_ID`     | The ID of the access key. Or use `TIDYNOTEBOOK_S3_ACCESS_KEY_ID_FILE`.                 |              |
| `TIDYNOTEBOOK_S3_SECRET_ACCESS_KEY` | The secret of the access key. Or use `TIDYNOTEBOOK_S3_SECRET_ACCESS_KEY_FILE`.         |              |

<details>
<summary>Settings for imports with more than one copy of the app</summary>

One copy of the app can keep the defaults.

| Setting                                   | What it does                                                                                                            | Default |
| ----------------------------------------- | ----------------------------------------------------------------------------------------------------------------------- | ------- |
| `TIDYNOTEBOOK_ARCHIVE_INTAKE_V2`          | Use `off` on each new copy while copies of a release before database version 71 still run. Then set it to `on`.         | `on`    |
| `TIDYNOTEBOOK_ARCHIVE_INACTIVITY_CLEANUP` | `on` removes imports that nobody finished. Use it only when all copies run a release with database version 71 or later. | `off`   |

</details>

## Logs and errors

See [Monitor the server](operations.md).

| Setting                                  | What it does                                                                    | Default |
| ---------------------------------------- | ------------------------------------------------------------------------------- | ------- |
| `TIDYNOTEBOOK_LOG_LEVEL`                 | How much the app writes: `silent`, `fatal`, `error`, `warn`, `info` or `debug`. | `info`  |
| `TIDYNOTEBOOK_SENTRY_DSN`                | The address of your Sentry project for errors of the server.                    | off     |
| `TIDYNOTEBOOK_SENTRY_WEB_DSN`            | The address of your Sentry project for errors in the browser.                   | off     |
| `TIDYNOTEBOOK_SENTRY_ENVIRONMENT`        | A name such as `production` that Sentry shows with each error.                  |         |
| `TIDYNOTEBOOK_SENTRY_TRACES_SAMPLE_RATE` | The part of all requests that Sentry gets with their times, from 0 to 1.        | `0.05`  |

## Analytics

See [Product analytics](analytics.md).

| Setting                                  | What it does                                                                                                                                    | Default |
| ---------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------- | ------- |
| `TIDYNOTEBOOK_ANALYTICS`                 | `off`, or `log` to write the events to the log. `posthog` is only for the hosted service.                                                       | `off`   |
| `TIDYNOTEBOOK_ANALYTICS_ID_KEY`          | A secret of 32 to 512 characters that hides the account IDs. It is necessary when analytics is on. Or use `TIDYNOTEBOOK_ANALYTICS_ID_KEY_FILE`. |         |
| `TIDYNOTEBOOK_ANALYTICS_MIN_PRIORITY`    | The lowest priority to record: `p0`, `p1`, `p2` or `p3`.                                                                                        | `p2`    |
| `TIDYNOTEBOOK_ANALYTICS_DISABLED_EVENTS` | Names of events that the app never records, separated by commas. A wrong name stops the start.                                                  |         |

<details>
<summary>Settings of the hosted service</summary>

A server that you run yourself cannot use these.

| Setting                                | What it does                                                                                                                                | Default |
| -------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------- | ------- |
| `TIDYNOTEBOOK_ANALYTICS_HOSTED`        | `true` only on the hosted service.                                                                                                          |         |
| `TIDYNOTEBOOK_ANALYTICS_HOSTED_ORIGIN` | The address of the hosted service. It must be an address of this server.                                                                    |         |
| `TIDYNOTEBOOK_ANALYTICS_POSTHOG_KEY`   | The key of the PostHog project. Or use `TIDYNOTEBOOK_ANALYTICS_POSTHOG_KEY_FILE`.                                                           |         |
| `TIDYNOTEBOOK_ANALYTICS_ENVIRONMENT`   | A name such as `staging` that PostHog gets with each event. It has 1 to 32 lowercase letters, digits and hyphens, and starts with a letter. |         |

</details>

## Limits for sign-in and sign-up

The app counts the attempts of each IP address. If there are too many, it answers
429 and the person must wait.

| Setting                              | What it does                                                                                   | Default |
| ------------------------------------ | ---------------------------------------------------------------------------------------------- | ------- |
| `TIDYNOTEBOOK_RATE_LIMIT_MAX`        | How many attempts one IP address can make.                                                     | `100`   |
| `TIDYNOTEBOOK_RATE_LIMIT_WINDOW_S`   | In how many seconds.                                                                           | `60`    |
| `TIDYNOTEBOOK_INGEST_RATE_LIMIT_MAX` | How many groups of analytics events one IP address, or one account, can send in the same time. | `30`    |

A public server can use lower limits for single actions. An empty setting uses the
limit above.

| Setting                                           | What it does                                                                                                                                                                                                                                   | Default                   |
| ------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------- |
| `TIDYNOTEBOOK_SIGNUP_RATE_LIMIT_MAX`              | Sign-ups, sign-up checks and sign-up links from one IP address, or from one IPv6 `/64` network.                                                                                                                                                | the limit above           |
| `TIDYNOTEBOOK_SIGNUP_RATE_LIMIT_WINDOW_S`         | In how many seconds.                                                                                                                                                                                                                           | the time above            |
| `TIDYNOTEBOOK_SIGNIN_RATE_LIMIT_MAX`              | Sign-ins from one IP address.                                                                                                                                                                                                                  | the limit above           |
| `TIDYNOTEBOOK_SIGNIN_RATE_LIMIT_WINDOW_S`         | In how many seconds.                                                                                                                                                                                                                           | the time above            |
| `TIDYNOTEBOOK_SIGNIN_ACCOUNT_RATE_LIMIT_MAX`      | Sign-ins to one account, from all IP addresses together.                                                                                                                                                                                       | no limit                  |
| `TIDYNOTEBOOK_SIGNIN_ACCOUNT_RATE_LIMIT_WINDOW_S` | In how many seconds. It needs the setting before it.                                                                                                                                                                                           | the time above            |
| `TIDYNOTEBOOK_PASSWORD_RESET_RATE_LIMIT_MAX`      | Requests for a new password from one IP address.                                                                                                                                                                                               | the limit above           |
| `TIDYNOTEBOOK_PASSWORD_RESET_RATE_LIMIT_WINDOW_S` | In how many seconds.                                                                                                                                                                                                                           | the time above            |
| `TIDYNOTEBOOK_ADDRESS_MAIL_LIMIT_MAX`             | Messages to one email address that a person can cause without a sign-in. Sign-up messages and password resets have separate counts with this limit. All spellings of one mailbox, such as `a.b@gmail.com` and `ab@gmail.com`, share one count. | `3`                       |
| `TIDYNOTEBOOK_ADDRESS_MAIL_LIMIT_WINDOW_S`        | In how many seconds.                                                                                                                                                                                                                           | `3600`, which is one hour |

## Sign-up check

See [Stop programs that sign up](open-sign-up.md#stop-programs-that-sign-up).

| Setting                             | What it does                                                                         | Default |
| ----------------------------------- | ------------------------------------------------------------------------------------ | ------- |
| `TIDYNOTEBOOK_SIGNUP_TURNSTILE`     | `on` adds the check of Cloudflare Turnstile to the sign-up page. It needs both keys. | `off`   |
| `TIDYNOTEBOOK_TURNSTILE_SITE_KEY`   | The site key. The browser gets it.                                                   |         |
| `TIDYNOTEBOOK_TURNSTILE_SECRET_KEY` | The secret key. Or use `TIDYNOTEBOOK_TURNSTILE_SECRET_KEY_FILE`.                     |         |

## Monthly limits

These are limits for the whole server in one calendar month, in UTC. After a limit,
only that action stops until the next month. The app itself still works.

| Setting                                     | What it does                                                                                                               | Default  |
| ------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------- | -------- |
| `TIDYNOTEBOOK_PUBLISHED_TRANSFER_CAP_BYTES` | The most that all published notes send, in bytes. After it, their links show a page that says that the link opens nothing. | no limit |
| `TIDYNOTEBOOK_DOWNLOAD_CAP_BYTES`           | The most that all accounts download, in bytes. After it, exports, images and the first sync of a new device wait.          | no limit |
| `TIDYNOTEBOOK_OBJECT_WRITE_CAP`             | The most write calls to S3. After it, image uploads and imports wait.                                                      | no limit |
| `TIDYNOTEBOOK_OBJECT_READ_CAP`              | The most read calls to S3. After it, images do not show.                                                                   | no limit |

The app counts in memory for up to 10 seconds, so a month can go a little above the
limit.

## Requests

You almost never need to change these.

| Setting                               | What it does                                                                                    | Default                      |
| ------------------------------------- | ----------------------------------------------------------------------------------------------- | ---------------------------- |
| `TIDYNOTEBOOK_MAX_BODY_BYTES`         | The largest request, in bytes. Image uploads and imports have their own limits.                 | `1048576`, which is 1 MB     |
| `TIDYNOTEBOOK_MAX_HEADER_BYTES`       | The largest headers of a request, in bytes.                                                     | `16384`                      |
| `TIDYNOTEBOOK_REQUEST_TIMEOUT_MS`     | How long one request can take to arrive, in milliseconds. A slow upload needs this time too.    | `60000`, which is one minute |
| `TIDYNOTEBOOK_UPLOAD_IDLE_TIMEOUT_MS` | The longest pause in an upload, in milliseconds. It must be shorter than the setting before it. | `10000`                      |

## Stop the server

| Setting                             | What it does                                                                                                                                                                                                                                                                | Default  |
| ----------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------- |
| `TIDYNOTEBOOK_SHUTDOWN_GRACE_MS`    | How long the app still takes requests after it says that it is not ready, in milliseconds. Without a proxy, you can use `0`.                                                                                                                                                | `5000`   |
| `TIDYNOTEBOOK_SHUTDOWN_DEADLINE_MS` | The longest time of a stop, in milliseconds. It must be longer than the setting before it.                                                                                                                                                                                  | `20000`  |
| `TIDYNOTEBOOK_STALL_LIMIT_MS`       | How long the app may answer nothing before it ends itself, in milliseconds, so that Docker starts it again. Use more than `10000`, or `0` to never end it. See [When the server stops answering](operations.md#when-the-server-stops-answering) before you make it shorter. | `120000` |

## Edge network and private port

See [Other ways to run the server](other-setups.md#behind-an-edge-network).

| Setting                           | What it does                                                                                                                                                                                                                 | Default |
| --------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------- |
| `TIDYNOTEBOOK_EDGE_PROOF_SECRETS` | The secret that your edge network sends in the header `x-edge-proof`. It has 32 to 512 characters without a space. Write two, with a comma between them, while you change it. Or use `TIDYNOTEBOOK_EDGE_PROOF_SECRETS_FILE`. |         |
| `TIDYNOTEBOOK_OPERATOR_PORT`      | A second port in the container, only for the operator API, the [metrics](operations.md#collect-metrics) and the health checks. The main port then does not serve the operator API. Never open it to the internet.            |         |

## Operator API

Your own service, for example for billing, can use this API to read and set the
limits of an account.

| Setting                            | What it does                                                                                                                                       | Default |
| ---------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------- | ------- |
| `TIDYNOTEBOOK_OPERATOR_TOKEN`      | The secret of the API, at least 32 characters without a space. Your service sends it as a bearer token. Or use `TIDYNOTEBOOK_OPERATOR_TOKEN_FILE`. | off     |
| `TIDYNOTEBOOK_ACCOUNT_PORTAL_URL`  | The address of your billing site, for example `https://billing.example.com`. The app then shows **Billing** in Settings. It needs the token.       |         |
| `TIDYNOTEBOOK_HOSTED_PLAN_DISPLAY` | Shows the plans of the hosted service. It needs a billing site.                                                                                    | off     |

<details>
<summary>How the app and your billing site work together</summary>

- The API is at `/api/operator/` and answers at every host name, so a service on a
  private network can reach it.
- When a person opens **Billing**, the app adds a token to the address. It works
  one time, for 60 seconds. Your site gives it to the operator API to learn which
  account it is.
- Your site can send a person back to `/portal?path=/account`, for example. The app
  asks for a sign-in if necessary, and then opens that path of your site.
- A locked account can open **Billing**, to unlock itself.

</details>

## Release and setup code

| Setting                   | What it does                                                                                                                                            | Default                             |
| ------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------- |
| `TIDYNOTEBOOK_IMAGE`      | The exact image to run. See [Pin the image by its digest](published-images.md#pin-the-image-by-its-digest).                                             | the release of `compose.yaml`       |
| `TIDYNOTEBOOK_SETUP_CODE` | The code for the first account, 16 to 256 characters without a space. The app ignores it when an account exists. Or use `TIDYNOTEBOOK_SETUP_CODE_FILE`. | a code in `data/secrets/setup_code` |

## Settings for a server without Compose

The file `compose.yaml` sets these for you. Set them only when you
[run the image yourself](other-setups.md#without-compose).

| Setting                               | What it does                                                                                                                                | Default                              |
| ------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------ |
| `TIDYNOTEBOOK_HOST`                   | The address that the app listens on in the container.                                                                                       |                                      |
| `TIDYNOTEBOOK_STORAGE_ROOT`           | The folder for images and files in the container.                                                                                           |                                      |
| `TIDYNOTEBOOK_DATABASE_URL`           | The address of the database for the app. Or use `TIDYNOTEBOOK_DATABASE_URL_FILE`.                                                           |                                      |
| `TIDYNOTEBOOK_AUTH_DATABASE_URL`      | The address of the database for the sign-in. It has a different user. Or use `TIDYNOTEBOOK_AUTH_DATABASE_URL_FILE`.                         |                                      |
| `TIDYNOTEBOOK_AUTH_SECRET`            | The secret that protects the sessions, 32 to 512 characters. Or use `TIDYNOTEBOOK_AUTH_SECRET_FILE`.                                        |                                      |
| `TIDYNOTEBOOK_MIGRATION_DATABASE_URL` | For `migrate` only: the address of the database with an administrator. Or use `TIDYNOTEBOOK_MIGRATION_DATABASE_URL_FILE`.                   | the file `migration_database_url`    |
| `TIDYNOTEBOOK_RUNTIME_PASSWORD`       | For `migrate` only: the password for the database user `notesapp_app`, at least 12 characters. Or use `TIDYNOTEBOOK_RUNTIME_PASSWORD_FILE`. | the file `runtime_database_password` |
| `TIDYNOTEBOOK_AUTH_PASSWORD`          | For `migrate` only: the password for the database user `notesapp_auth`. It must be different. Or use `TIDYNOTEBOOK_AUTH_PASSWORD_FILE`.     | the file `auth_database_password`    |

Here, `TIDYNOTEBOOK_ORIGIN`, `TIDYNOTEBOOK_LOG_LEVEL`,
`TIDYNOTEBOOK_MAX_BODY_BYTES`, `TIDYNOTEBOOK_MAX_HEADER_BYTES` and
`TIDYNOTEBOOK_REQUEST_TIMEOUT_MS` have no default, so set them too.
`TIDYNOTEBOOK_PORT` is the port that the app listens on.

## Older installations

These settings work only with `docker-compose.yml` from a copy of the repository.
See [how to move to the one-file install](other-setups.md#move-from-a-copy-of-the-repository).

| Setting                         | What it does                                                                          | Default |
| ------------------------------- | ------------------------------------------------------------------------------------- | ------- |
| `TIDYNOTEBOOK_DATABASE_DIR`     | The folder of the database.                                                           |         |
| `TIDYNOTEBOOK_STORAGE_DIR`      | The folder of the images and files.                                                   |         |
| `TIDYNOTEBOOK_SECRETS_DIR`      | The folder of the passwords and keys.                                                 |         |
| `TIDYNOTEBOOK_PUBLISHED_DOMAIN` | The host name of `TIDYNOTEBOOK_PUBLISHED_ORIGIN`, for the proxy of the `tls` profile. |         |
| `TIDYNOTEBOOK_TLS_DIR`          | The folder of the certificates of the `tls` profile.                                  |         |
| `TIDYNOTEBOOK_LEGAL_DIR`        | The folder with `terms.md` and `privacy.md`.                                          |         |
| `TIDYNOTEBOOK_LOG_MAX_SIZE`     | The size of one log file. With `compose.yaml`, this is always 10 MB.                  |         |
| `TIDYNOTEBOOK_LOG_MAX_FILE`     | How many log files Docker keeps. With `compose.yaml`, this is always 5.               |         |
| `POSTGRES_USER`                 | The administrator of the database.                                                    |         |
| `POSTGRES_DB`                   | The name of the database.                                                             |         |
| `COMPOSE_FILE`                  | The Compose files to use. The files in `docker/` add email, S3 and more.              |         |

Up to release 0.38.26, all settings started with `NOTESAPP_` in place of
`TIDYNOTEBOOK_`. The app still reads an old name if the new one is not there, and
the log tells you which old names it found. Change them in `.env` when you can.
The settings that `docker-compose.yml` requires, such as
`TIDYNOTEBOOK_SECRETS_DIR`, must have the new name.
