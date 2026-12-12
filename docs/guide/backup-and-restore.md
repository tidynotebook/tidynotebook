# Backup and restore

Make encrypted, verified backups with the backup scripts, and restore one into
a new installation. For a plain archive of the whole folder, see
[Back up and restore](self-hosting.md#back-up-and-restore).

A backup is proof of recovery only after a restore test passes. Test a restore
on a separate, empty installation.

## Before you start

The scripts run on the host. Install Node.js, GnuPG, `tar` and `flock`, and
get the scripts of your release:

```bash
git clone --depth 1 --branch v0.38.23 https://github.com/tidynotebook/tidynotebook.git ~/tidynotebook-tools
```

Use the tag of the release that you run. The commands below use the folder
layout of [Self-hosting](self-hosting.md) in `~/tidynotebook`, and a separate
encrypted backup folder, `/mnt/backups/tidynotebook`. Run them in
`~/tidynotebook`.

The scripts read three files that the `init` service made:

- `data/secrets/migration_database_url`: the database address.
- `data/secrets/backup_key`: the passphrase that encrypts the backups.
- `data/secrets/installation_id`: the ID of this installation. A backup of
  another installation is refused.

Keep a copy of `backup_key` and `installation_id` away from the server. A
restore needs both. Copy the files, do not retype them.

## Make a backup

Stop the app, so that the database and the files match. Then run the backup and
start the app again:

```bash
docker compose stop app
sudo ~/tidynotebook-tools/tools/ops/backup.sh \
  --storage-root "$PWD"/data/storage \
  --backup-root /mnt/backups/tidynotebook \
  --database-url-file "$PWD"/data/secrets/migration_database_url \
  --key-file "$PWD"/data/secrets/backup_key \
  --installation-id-file "$PWD"/data/secrets/installation_id \
  --postgres-container tidynotebook-postgres-1
docker compose start app
```

The command dumps the database, copies each attachment that the database
names, encrypts the archive with GnuPG AES-256, and checks the result. It keeps
one backup for each of the newest seven days and each of the newest four weeks.

Make a backup each day with the scheduler of your host. Copy the archives to
storage away from the server, without the backup key. Raise an alert when the
newest archive is older than one day.

For an installation with S3 storage, first install the dependencies of the
scripts with `pnpm install --frozen-lockfile` in `~/tidynotebook-tools`. Then
add `--object-store-config-file FILE` to the backup and restore commands. The
file is JSON with `bucket`, `region`, `endpoint`, `accessKeyIdFile` and
`secretAccessKeyFile`, and has mode `0600`. The archive then holds the images
of the bucket too.

## Verify a backup

This command decrypts one archive and checks it. It restores nothing.

```bash
sudo ~/tidynotebook-tools/tools/ops/verify-backup.sh \
  --backup-file /mnt/backups/tidynotebook/backup-20260906-120000Z.tar.gpg \
  --key-file "$PWD"/data/secrets/backup_key \
  --installation-id-file "$PWD"/data/secrets/installation_id
```

## Restore

A restore fills a new, empty installation. It never replaces data.

1. Start a new installation, as in [Self-hosting](self-hosting.md#start-the-server).
   Do not create an account.
2. Stop the app:

   ```bash
   docker compose stop app
   ```

3. Put your saved copies of `backup_key` and `installation_id` in
   `data/secrets`, in place of the new files:

   ```bash
   sudo cp /media/usb/backup_key /media/usb/installation_id data/secrets/
   sudo chown 10001:10001 data/secrets/backup_key data/secrets/installation_id
   sudo chmod 600 data/secrets/backup_key data/secrets/installation_id
   ```

4. Restore the archive:

   ```bash
   sudo ~/tidynotebook-tools/tools/ops/restore.sh \
     --backup-file /mnt/backups/tidynotebook/backup-20260906-120000Z.tar.gpg \
     --storage-root "$PWD"/data/storage \
     --database-url-file "$PWD"/data/secrets/migration_database_url \
     --key-file "$PWD"/data/secrets/backup_key \
     --installation-id-file "$PWD"/data/secrets/installation_id \
     --postgres-container tidynotebook-postgres-1
   sudo chown -R 10001:10001 data/storage
   ```

   To restore into S3, use a new, empty bucket. Add
   `--object-store-config-file FILE` for that bucket, and set the S3 settings
   of the new installation to the same bucket before you start it.

5. Start the app and check it:

   ```bash
   docker compose up -d
   curl http://localhost:3000/ready
   ```

   Sign in as the restored administrator, and open some notes and images.

6. The new installation has a new session key, so everyone signs in again. If
   the app sends mail, open **Settings**, select **Manage accounts**, enter the
   mail password again under **Mail**, and select **Send a test message**.

The script refuses a database that has data, a storage folder that is not
empty, and an S3 bucket that has objects. When a restore fails, start again
with a new, empty installation.

## Account recovery

A person who forgets the password selects **Forgot password** on the sign-in
page, when the app can send mail. Otherwise, set a new password from the
server. The command asks for the password and signs the account out
everywhere:

```bash
docker compose exec app node server/dist/cli/recover-account.js --email person@example.com
```
