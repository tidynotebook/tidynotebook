# Other ways to run the server

Most people do not need this page. It is for a server that does not use the
[usual install](self-hosting.md) with one Compose file.

## Two copies on one server

Every copy uses the name `tidynotebook` in Docker. If you start a second folder
in the usual way, Docker thinks that it is the first one, and replaces it.

Give the second copy another port in its `.env`:

```dotenv
TIDYNOTEBOOK_PORT=3001
```

Then always use another name with `-p` in its folder:

```bash
docker compose -p tidynotebook-two up -d
```

## Without Compose

The image runs on any platform for containers. You need a PostgreSQL
database, version 16 or newer. The usual install uses PostgreSQL 18.
The image has these commands:

- **`migrate`** updates the database and stops.
- **`serve`** starts the app.
- **No command** does both, one after the other.

For each new release, run `migrate` one time, then start the `serve` containers.
A `serve` container is ready only when the database has the correct version.

The two commands need different secrets:

| Command   | Settings that it needs                                                                                                                                                                                                                                       |
| --------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `migrate` | `TIDYNOTEBOOK_MIGRATION_DATABASE_URL`, `TIDYNOTEBOOK_RUNTIME_PASSWORD` and `TIDYNOTEBOOK_AUTH_PASSWORD`                                                                                                                                                      |
| `serve`   | `TIDYNOTEBOOK_DATABASE_URL`, `TIDYNOTEBOOK_AUTH_DATABASE_URL` and `TIDYNOTEBOOK_AUTH_SECRET`, and also `TIDYNOTEBOOK_ORIGIN`, `TIDYNOTEBOOK_LOG_LEVEL`, `TIDYNOTEBOOK_MAX_BODY_BYTES`, `TIDYNOTEBOOK_MAX_HEADER_BYTES` and `TIDYNOTEBOOK_REQUEST_TIMEOUT_MS` |

Each secret can also come from a file. See
[Settings for a server without Compose](configuration.md#settings-for-a-server-without-compose).

Each `serve` container opens at most 33 connections to the database. If you run
more than one, make sure that the database permits all of them. If the address of
your app has a port, set `TIDYNOTEBOOK_PORT` to the same port.

## Behind an edge network

An edge network, such as a content delivery network, stands between the internet
and your server. But a person who knows the address of your server can go around
it. To stop this, let the edge network prove itself with a secret.

1. **Make a long random secret**

   ```bash
   openssl rand -hex 32
   ```

2. **Give it to the edge network**

   Configure the edge network to add the header `x-edge-proof` with this secret to
   each request.

3. **Give it to the app**

   Add this line to `.env`, and start the app again. The app now refuses each
   request without the header.

   ```dotenv
   TIDYNOTEBOOK_EDGE_PROOF_SECRETS=your-secret
   ```

To change the secret later, write the old and the new one with a comma between
them. Change the edge network, then remove the old secret.

## Connect a billing service

Your own service, such as one for billing, can read and set the limits of an
account through the operator API. Set `TIDYNOTEBOOK_OPERATOR_TOKEN` to turn it on,
and `TIDYNOTEBOOK_OPERATOR_PORT` to serve it only on a private port. See
[Operator API](configuration.md#operator-api) for the settings, and the
[API reference](../../packages/api-contract/openapi.yaml) for the operations.

## Move from a copy of the repository

Before release 0.38.23, the guide used the file `docker-compose.yml` in a copy of
the repository. You can move such a server to the one-file install. Your data and
your passwords stay the same.

1. **Make a backup and stop the server**

   In the old folder, run `docker compose down`.

2. **Move the data into a new folder**

   In the old `.env`, look for `TIDYNOTEBOOK_DATABASE_DIR`,
   `TIDYNOTEBOOK_STORAGE_DIR` and `TIDYNOTEBOOK_SECRETS_DIR`. Use their values in
   place of the three old paths here:

   ```bash
   mkdir -p ~/tidynotebook/data
   cd ~/tidynotebook
   sudo mv /srv/tidynotebook/postgres data/postgres
   sudo mv /srv/tidynotebook/storage data/storage
   sudo cp -a /etc/tidynotebook/secrets data/secrets
   ```

3. **Copy your settings**

   Make a new `.env` in this folder, and copy the settings that you changed, such
   as `TIDYNOTEBOOK_ORIGIN`. Do not copy the three folder settings,
   `TIDYNOTEBOOK_IMAGE` or `COMPOSE_FILE`.

4. **Add the secrets that the old files set**

   If `COMPOSE_FILE` named more files, those files gave some secrets to the app.
   Now you name them yourself. The path in the app starts with `/secrets/`.

   For email, add this line:

   ```dotenv
   TIDYNOTEBOOK_SMTP_PASSWORD_FILE=/secrets/smtp_password
   ```

   For S3, add these lines:

   ```dotenv
   TIDYNOTEBOOK_OBJECT_STORE=s3
   TIDYNOTEBOOK_S3_ACCESS_KEY_ID_FILE=/secrets/s3_access_key_id
   TIDYNOTEBOOK_S3_SECRET_ACCESS_KEY_FILE=/secrets/s3_secret_access_key
   ```

5. **Start the new server**

   ```bash
   curl -fsSLO https://github.com/tidynotebook/tidynotebook/releases/latest/download/compose.yaml
   docker compose up -d
   ```

   Sign in and look at your notes.
