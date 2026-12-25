# Back up and restore

Keep a safe copy of all your notes, images, accounts and settings, and bring it
back on the same server or on a new one.

A backup is one file that holds the whole `tidynotebook` folder. If your images
are [in S3](object-storage.md), this file does not hold them. Use
[encrypted backups](encrypted-backups.md) then.

## Make a backup

Run these commands in the `tidynotebook` folder. If you
[use your own domain](domain.md) with Caddy, write `docker compose --profile
https` in place of `docker compose`.

1. **Stop the app**

   Then nothing changes while you copy the files.

   ```bash
   docker compose down
   ```

2. **Copy the folder into one file**

   The file gets the date and time in its name, so it never replaces an older
   backup.

   ```bash
   sudo sh -c 'umask 077; tar -czf "../tidynotebook-$(date +%Y%m%d-%H%M%S).tar.gz" .'
   ```

3. **Start the app again**

   ```bash
   docker compose up -d
   ```

4. **Copy the file to another place**

   The file is next to the `tidynotebook` folder. Copy it to another computer or
   to cloud storage. It holds your passwords, so keep it in an encrypted place.

   Only the administrator of the server can read the file, because of the
   `umask 077` in step 2. Use `sudo` to copy it.

> [!TIP]
> **You have a backup.** Do this regularly, and always before an update.

The app is off for a short time during this backup. To make backups that a
script can check, see [Encrypted backups](encrypted-backups.md).

## Restore a backup

If you use your own domain with Caddy, write `docker compose --profile https` in
place of `docker compose` here too.

1. **Stop the old app**

   If the old app still runs on this server, stop it. In its folder, run:

   ```bash
   docker compose down
   ```

2. **Extract the backup into a new, empty folder**

   Use the name of your own file.

   ```bash
   mkdir tidynotebook-restored
   cd tidynotebook-restored
   sudo tar -xzpf ../tidynotebook-20260131-020000.tar.gz
   ```

3. **Start the app**

   ```bash
   docker compose up -d
   ```

4. **Look at your notes**

   Open the app at its usual address in a private window of the browser, and
   sign in. Open some notes and images. If the new server has another address,
   first change `TIDYNOTEBOOK_ORIGIN` in `.env`.

   Your usual browser can have notes that wait to go to the server. It sends
   them when you open the app there, so do step 5 first.

5. **Check the published links**

   Each link is again as it was at the time of the backup. A link that you
   revoked later is open again. Look at **Published links** in the private
   window, and revoke each link that must be closed. Ask each person who
   publishes notes to do the same before they use the app.

After a server is restored from a backup, devices keep their newer words and
tasks. The app sends them to the server again when it connects, and each note that
goes back gets a new version in its history.

## Test a backup

A backup is safe only when you know that you can restore it. You can do a test on
the same server while the real app runs. The test copy needs its own name and its
own port.

1. **Extract the backup into a test folder**

   ```bash
   mkdir tidynotebook-test
   cd tidynotebook-test
   sudo tar -xzpf ../tidynotebook-20260131-020000.tar.gz
   ```

2. **Give the copy another port**

   Open `.env` in the test folder, or make it with `sudo`. Remove the lines with
   `TIDYNOTEBOOK_ORIGIN` and `TIDYNOTEBOOK_PORT`, and add these:

   ```dotenv
   TIDYNOTEBOOK_ORIGIN=http://localhost:3001
   TIDYNOTEBOOK_PORT=3001
   ```

3. **Start the copy with another name**

   ```bash
   docker compose -p tidynotebook-test up -d
   ```

   Without `-p`, Docker thinks that the copy is the real app, and replaces it.

4. **Look at the copy**

   Open `http://localhost:3001` on the server, sign in, and open some notes. The
   copy can send real reminders and emails, so do not let it run for long.

5. **Remove the copy**

   Look at the name of the folder before you delete it.

   ```bash
   docker compose -p tidynotebook-test down
   cd ..
   sudo rm -r tidynotebook-test
   ```

## If something goes wrong

<details>
<summary>The app does not start after a restore</summary>

Read the log:

```bash
docker compose logs app
```

Make sure that you extracted the file with `sudo` and with the letter `p` in
`-xzpf`. Together, they keep the owners of the files, and the app needs them.

</details>

<details>
<summary>Can I restore a backup into an older release?</summary>

No. The backup holds the `compose.yaml` of its own release. Start with that file,
then [update](update.md) if you want to.

</details>
