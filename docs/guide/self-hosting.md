# Self-hosting

Run Tidy Notebook on your own server with one Compose file. You do not need a
clone of the repository, a build, or a registry login.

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
`compose.yaml`. Run every later command in this folder.

To open the app from another device, make a file named `.env` next to
`compose.yaml` with this line. Replace the address with the address of your
server. Then run `docker compose up -d` again.

```bash
TIDYNOTEBOOK_ORIGIN=http://192.168.1.20:3000
```

The app answers only the address in `TIDYNOTEBOOK_ORIGIN`. The port is open on
every network interface of the host. To keep it on this host only, add
`TIDYNOTEBOOK_BIND_HOST=127.0.0.1`. Use HTTPS before you
open the server to the internet. See [Set up HTTPS](#set-up-https).

If the app does not start, read its log:

```bash
docker compose logs app
```

## Create the first account

The first account is the administrator. The setup screen asks for a setup
code, so only a person who can read the server log can create this account.

1. Find the setup code in the log:

   ```bash
   docker compose logs app | grep 'setup code'
   ```

2. Open the address of your server. The page says **Create your account**.
3. Enter your email address, a password of at least 15 characters, and the
   setup code.
4. Select **Create account**.

The server prints the code at each start until the first account exists.
After that, the code has no use.

To make the account from the terminal instead, run
`docker compose exec app node server/dist/cli/bootstrap.js --email you@example.com`.

To invite other people, see [Accounts and invitations](accounts.md).

## Configuration

Put settings in the `.env` file next to `compose.yaml`, one per line. Then run
`docker compose up -d` to apply them.

| Setting                        | Default                 | What it does                                                                 |
| ------------------------------ | ----------------------- | ---------------------------------------------------------------------------- |
| `TIDYNOTEBOOK_ORIGIN`          | `http://localhost:3000` | The address that people open. The app refuses other addresses.               |
| `TIDYNOTEBOOK_BIND_HOST`       | `0.0.0.0`               | The host address of the port. Use `127.0.0.1` to refuse other devices.       |
| `TIDYNOTEBOOK_PORT`            | `3000`                  | The port on the host.                                                        |
| `TIDYNOTEBOOK_DOMAIN`          | `localhost`             | The domain of the HTTPS proxy.                                               |
| `TIDYNOTEBOOK_TRUSTED_PROXIES` | empty                   | The proxy that the app believes. Set `uniquelocal` with the HTTPS proxy.     |
| `TIDYNOTEBOOK_SMTP_URL`        | empty                   | The mail server, for example `smtps://user:password@smtp.example.com:465`.   |
| `TIDYNOTEBOOK_MAIL_FROM`       | empty                   | The sender of each message, for example `Tidy Notebook <notes@example.com>`. |

An administrator can also set the mail server in the app, with no setting
here. For mail, sign-up, S3 storage and your own proxy, see
[Server operations](operations.md). [Configuration](configuration.md) lists
every setting.

`.env` can hold passwords, so make it readable only by you:
`chmod 600 .env`.

## The data folder

| Folder          | What it holds                                         |
| --------------- | ----------------------------------------------------- |
| `data/postgres` | The database.                                         |
| `data/storage`  | The images and files of the notes.                    |
| `data/secrets`  | The passwords, the keys and the setup code.           |
| `data/caddy`    | The HTTPS certificates, when you use the HTTPS proxy. |

The `init` service makes the missing files in `data/secrets` at each start. It
never replaces a file that exists. Copy `data/secrets/backup_key` and
`data/secrets/installation_id` to a safe place away from the server. An
encrypted backup cannot be restored without them.

Put the `data` folder on an encrypted disk.

## Set up HTTPS

The Compose file has an optional Caddy proxy. It gets a certificate for your
domain.

1. Point your domain at the server. Make sure that ports 80 and 443 reach it.
2. Add these lines to `.env`:

   ```bash
   TIDYNOTEBOOK_DOMAIN=notes.example.com
   TIDYNOTEBOOK_ORIGIN=https://notes.example.com
   TIDYNOTEBOOK_TRUSTED_PROXIES=uniquelocal
   ```

3. Start the proxy with the app:

   ```bash
   docker compose --profile https up -d
   ```

Use the same `--profile https` option in every later `up` command. To use your
own proxy, see [Server operations](operations.md#use-your-own-reverse-proxy).

## Back up and restore

Stop the server, archive the folder, and start the server again:

```bash
docker compose down
sudo tar -czf ../tidynotebook-$(date +%Y%m%d-%H%M%S).tar.gz .
docker compose up -d
```

Each archive has a new name, so a failed run never replaces an earlier archive.
The archive holds the passwords. Keep it on encrypted storage, away from the
server. With S3 storage, the archive does not hold the images in the bucket.
Use the encrypted backup of [Backup and restore](backup-and-restore.md)
instead.

To restore, extract the archive into an empty folder on any host, then start
the server from that folder:

```bash
mkdir tidynotebook && cd tidynotebook
sudo tar -xzpf ../tidynotebook-20260131-020000.tar.gz
docker compose up -d
```

For encrypted backups that you can make while the server runs, see
[Backup and restore](backup-and-restore.md).

## Upgrade

Each release is on the
[Releases](https://github.com/tidynotebook/tidynotebook/releases) page. Only the
newest release gets fixes, also for security problems. Upgrade at least once a
month. To get a message for each release, select **Watch**, then **Custom**,
then **Releases** on the GitHub page of the repository.

1. Read the release notes. Do the steps in each **Operator changes** section.
2. Make a backup.
3. Download the new Compose file and start it:

   ```bash
   curl -fsSLO https://github.com/tidynotebook/tidynotebook/releases/latest/download/compose.yaml
   docker compose pull
   docker compose up -d
   ```

The app updates the database when it starts. You can skip releases. To go
back, put the old `compose.yaml` in place and restore the backup that you made
before the upgrade. An older release cannot open a database that a newer
release updated.

To pin the image by its digest, see [Releases and images](published-images.md).

## Move a repository checkout to this layout

An installation that runs `docker-compose.yml` from a clone of the repository
can move to the one-file layout. The data and the passwords stay the same.

1. Make a backup. In the clone, stop the server with `docker compose down`.
2. Make the new folder and move the three data folders of `.env` into it:

   ```bash
   mkdir -p ~/tidynotebook/data && cd ~/tidynotebook
   sudo mv /srv/tidynotebook/postgres data/postgres
   sudo mv /srv/tidynotebook/storage data/storage
   sudo cp -a /etc/tidynotebook/secrets data/secrets
   ```

   Use the values of `TIDYNOTEBOOK_DATABASE_DIR`, `TIDYNOTEBOOK_STORAGE_DIR` and
   `TIDYNOTEBOOK_SECRETS_DIR` from the old `.env`.

3. Copy the settings that you changed, such as `TIDYNOTEBOOK_ORIGIN`, from the old
   `.env` to a new `.env` in this folder. Do not copy the folder settings,
   `TIDYNOTEBOOK_IMAGE` or `COMPOSE_FILE`. For a secret file that an old Compose
   file mounted, such as `smtp_password`, set its `_FILE` setting to
   `/secrets/<name>`, for example `TIDYNOTEBOOK_SMTP_PASSWORD_FILE=/secrets/smtp_password`.
   An installation with `docker/compose.s3.yaml` also needs
   `TIDYNOTEBOOK_OBJECT_STORE=s3`,
   `TIDYNOTEBOOK_S3_ACCESS_KEY_ID_FILE=/secrets/s3_access_key_id` and
   `TIDYNOTEBOOK_S3_SECRET_ACCESS_KEY_FILE=/secrets/s3_secret_access_key`, because
   that file set them.
4. Download `compose.yaml` and start the server, as in
   [Start the server](#start-the-server).

## Turn on MCP

MCP lets a person connect an AI assistant to their account. To turn it on, add
the public HTTPS address of the app to `.env`, then run `docker compose up -d`:

```bash
TIDYNOTEBOOK_MCP_ORIGIN=https://notes.example.com
```

Give people that address followed by `/mcp`. See
[Connect an AI assistant](mcp.md).
