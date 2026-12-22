# Encrypted backups

Make backups that are encrypted and checked, with scripts that you can run each
night. They can also copy the images from an [S3 bucket](object-storage.md).

For most servers, the [simple backup](backup-and-restore.md) is sufficient.

## Before you start

The scripts run on Linux, on the server itself and not in Docker. They need
Node.js, GnuPG, `tar` and `flock`.

1. **See which release you run**

   ```bash
   docker compose images app
   ```

2. **Download the scripts of that release**

   Put your version after the `v`.

   ```bash
   git clone --depth 1 --branch v0.38.40 https://github.com/tidynotebook/tidynotebook.git ~/tidynotebook-tools
   ```

3. **Save two keys in a safe place**

   Copy `data/secrets/backup_key` and `data/secrets/installation_id` to a place
   away from the server, for example a password manager or a USB stick. Copy the
   files, do not type them. Without them, nobody can restore a backup, also not
   you.

The commands on this page use the folder `/mnt/backups/tidynotebook` for the
backups. Use your own folder, on an encrypted disk. Run all commands in the
`tidynotebook` folder.

## Make a backup

The app must be off, so that the database and the images match. The database
stays on.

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

The script copies the database and all images, encrypts them with GnuPG AES-256,
and checks the result. It keeps one backup for each of the last seven days, and
one for each of the last four weeks.

Run it each day with the scheduler of your server, for example cron. Then:

- Copy the backups to another place. Do not put the backup key there.
- Get a warning when the newest backup is older than one day.

The backup holds the notes, accounts and images. It does not hold `.env` or the
other files in `data/secrets`. Keep a copy of `.env` too.

## Check a backup

This opens one backup and checks it. It changes nothing.

```bash
sudo ~/tidynotebook-tools/tools/ops/verify-backup.sh \
  --backup-file /mnt/backups/tidynotebook/backup-20260906-120000Z.tar.gpg \
  --key-file "$PWD"/data/secrets/backup_key \
  --installation-id-file "$PWD"/data/secrets/installation_id
```

Only a real restore proves that a backup is good. Do one on another server from
time to time.

## Restore

A restore fills a new, empty server. It never replaces data.

1. **Install a new server**

   Do step 1 of [Install](self-hosting.md#install). Do not create an account.
   Then download the scripts, as described above.

2. **Stop the app**

   ```bash
   docker compose stop app
   ```

3. **Put your two saved keys in place**

   ```bash
   sudo cp /media/usb/backup_key /media/usb/installation_id data/secrets/
   sudo chown 10001:10001 data/secrets/backup_key data/secrets/installation_id
   sudo chmod 600 data/secrets/backup_key data/secrets/installation_id
   ```

4. **Restore the backup**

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

5. **Start the app**

   Put your saved `.env` in the folder first, if you have one.

   ```bash
   docker compose up -d
   ```

6. **Look at your notes**

   Sign in and open some notes and images. All people must sign in again.

7. **Enter the mail password again**

   If you set up email in the app, open **Settings**, then **Mail**. Enter the
   password, select **Save**, then select **Send a test message**.

## With images in S3

The scripts can copy the images from the bucket into the backup.

1. **Install what the scripts need**

   This needs [pnpm](https://pnpm.io/installation).

   ```bash
   cd ~/tidynotebook-tools
   pnpm install --frozen-lockfile
   ```

2. **Describe the bucket in a file**

   Make a JSON file with your own values. The two last lines name files that hold
   the keys. Make all three files readable only by the owner, with `chmod 600`.

   ```json
   {
     "bucket": "tidynotebook-images",
     "region": "auto",
     "endpoint": "https://<account>.r2.cloudflarestorage.com",
     "accessKeyIdFile": "/root/s3_access_key_id",
     "secretAccessKeyFile": "/root/s3_secret_access_key"
   }
   ```

3. **Name the file in the commands**

   Add `--object-store-config-file` and the path of the JSON file to the backup
   command and to the restore command.

To restore, use a new, empty bucket. Set the same bucket in `.env` before you start
the app.

## If something goes wrong

<details>
<summary>The restore says that the server is not empty</summary>

The script accepts only a database, a storage folder and a bucket with no data. If
a restore stopped in the middle, start again with a new server folder.

</details>

<details>
<summary>The script says that the backup is from another installation</summary>

The file `installation_id` does not belong to this backup. Use the copy that you
saved from the old server.

</details>

<details>
<summary>The script does not find the database container</summary>

Look at its name with `docker compose ps`, and write that name after
`--postgres-container`.

</details>
