# Self-hosting

This page is for the person who runs the server. You run Tidy Notebook with
one Compose file. You do not need a clone of the repository, a build, or a
registry login.

## Start the server

You need Docker Engine with Docker Compose 2.24 or later, on Linux `amd64` or
`arm64`. On macOS and Windows, use Docker Desktop.

Make a folder, download the Compose file into it, and start the server:

```bash
mkdir tidynotebook && cd tidynotebook
curl -fsSLO https://github.com/tidynotebook/tidynotebook/releases/latest/download/compose.yaml
docker compose up -d
```

Open `http://localhost:3000`. The setup screen shows.

On the first start, Compose downloads the images, makes the passwords, and
prepares the database. All data stays in the `data` folder next to
`compose.yaml`.

To open the app from another device, make a file named `.env` next to
`compose.yaml` with these two lines. Replace the address with the address of
your server. Then run `docker compose up -d` again.

```bash
NOTESAPP_BIND_HOST=0.0.0.0
NOTESAPP_ORIGIN=http://192.168.1.20:3000
```

The app answers only the address in `NOTESAPP_ORIGIN`. Use HTTPS before you
open the server to the internet. See [Set up HTTPS](#set-up-https).

If the app does not start, read its log:

```bash
docker compose logs app
```

## Create the first account

The first account is the administrator. The setup screen is open only until
this account exists, so create it immediately after the first start.

1. Open the address of your server. The page says **Create your account**.
2. Enter your email address and a password of at least 15 characters.
3. Select **Create account**.

To invite other people, see [Accounts and invitations](accounts.md).

## Configuration

Put settings in the `.env` file next to `compose.yaml`, one per line. Then run
`docker compose up -d` to apply them.

| Setting                    | Default                 | What it does                                                                 |
| -------------------------- | ----------------------- | ---------------------------------------------------------------------------- |
| `NOTESAPP_ORIGIN`          | `http://localhost:3000` | The address that people open. The app refuses other addresses.               |
| `NOTESAPP_BIND_HOST`       | `127.0.0.1`             | The host address of the port. Use `0.0.0.0` to accept other devices.         |
| `NOTESAPP_PORT`            | `3000`                  | The port on the host.                                                        |
| `NOTESAPP_DOMAIN`          | `localhost`             | The domain of the HTTPS proxy.                                               |
| `NOTESAPP_TRUSTED_PROXIES` | empty                   | The proxy that the app believes. Set `uniquelocal` with the HTTPS proxy.     |
| `NOTESAPP_SMTP_URL`        | empty                   | The mail server, for example `smtps://user:password@smtp.example.com:465`.   |
| `NOTESAPP_MAIL_FROM`       | empty                   | The sender of each message, for example `Tidy Notebook <notes@example.com>`. |

An administrator can also set the mail server in the app, with no setting
here. To keep images and uploads in S3 or a compatible store, see
[Server operations](operations.md). [Configuration](configuration.md) lists
every setting.

### Create the secret files

You do not make secret files. On each start, the `init` service makes the
missing ones in `data/secrets`. It never replaces a file that exists. Keep the
`data` folder private, and keep a copy of `data/secrets/backup_key` and
`data/secrets/installation_id` away from the server.

## Set up HTTPS

The Compose file has an optional Caddy proxy. It gets a certificate for your
domain.

1. Point your domain at the server. Make sure that ports 80 and 443 reach it.
2. Add these lines to `.env`:

   ```bash
   NOTESAPP_DOMAIN=notes.example.com
   NOTESAPP_ORIGIN=https://notes.example.com
   NOTESAPP_TRUSTED_PROXIES=uniquelocal
   ```

3. Start the proxy with the app:

   ```bash
   docker compose --profile https up -d
   ```

Use the same `--profile https` option in every later `up` command. To use
your own proxy, see [Server operations](operations.md).

## Prepare encrypted storage

The `data` folder holds the database, the attachments, and the passwords. Put
the folder on an encrypted disk, and keep your backups on encrypted storage
too.

## Back up and restore

Stop the server, archive the folder, and start the server again:

```bash
docker compose down
sudo tar -czf ../tidynotebook-$(date +%F).tar.gz .
docker compose up -d
```

The archive holds the passwords. Keep it on encrypted storage.

To restore, extract the archive into an empty folder on any host, then start
the server from that folder:

```bash
mkdir tidynotebook && cd tidynotebook
sudo tar -xzpf ../tidynotebook-2026-01-31.tar.gz
docker compose up -d
```

For encrypted and verified backups, see [Backup and restore](backup-and-restore.md).

## Upgrade

Make a backup first. Then download the new Compose file and start it:

```bash
curl -fsSLO https://github.com/tidynotebook/tidynotebook/releases/latest/download/compose.yaml
docker compose pull
docker compose up -d
```

The app updates the database when it starts. You cannot go back to an older
release after the update, except from a backup. Read the release notes and
[Upgrade](upgrade.md) before a large version step.

## Turn on MCP

MCP lets a person connect an AI assistant to their account. To turn it on, add
the public HTTPS address of the app to `.env`, then run `docker compose up -d`:

```bash
NOTESAPP_MCP_ORIGIN=https://notes.example.com
```

Give people that address followed by `/mcp`. See
[Connect an AI assistant](mcp.md).
