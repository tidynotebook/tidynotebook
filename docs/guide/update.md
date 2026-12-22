# Update

Move your server to the newest release. The app updates its database by itself,
and you can skip releases.

Only the newest release gets fixes, also for security problems. Update at least
once a month.

## Before you start

- Read the notes of the new release on the
  [Releases](https://github.com/tidynotebook/tidynotebook/releases) page. If they
  have a part with the name **Operator changes**, do what it says. If you skip
  releases, read the notes of those releases too.
- [Make a backup](backup-and-restore.md). You need it if you want to go back.

## Install the new release

Run these commands in the `tidynotebook` folder. If you
[use your own domain](domain.md) with Caddy, write `docker compose --profile
https` in place of `docker compose`.

1. **Download the new file**

   This replaces `compose.yaml`. Your settings are in `.env`, so they stay.

   ```bash
   curl -fsSLO https://github.com/tidynotebook/tidynotebook/releases/latest/download/compose.yaml
   ```

2. **Download and start the new release**

   ```bash
   docker compose pull
   docker compose up -d
   ```

3. **Check that it works**

   Wait a few seconds, then look at the state. It must say **healthy**, and the
   image must show the new version.

   ```bash
   docker compose ps
   ```

> [!TIP]
> **You have the newest release.** Reload the app in your browser.

## Remove the old release

This step is optional. The old release stays on the disk of the server and uses
some space. Show all releases that you have:

```bash
docker image ls ghcr.io/tidynotebook/tidynotebook
```

Then remove an old one by its version:

```bash
docker image rm ghcr.io/tidynotebook/tidynotebook:0.38.39
```

Do not use `docker image prune -a` for this if other apps run on the server. That
command can also remove their images.

## Get a message for each release

On the [GitHub page](https://github.com/tidynotebook/tidynotebook) of the
project, select **Watch**, then **Custom**, then **Releases**.

To report a security problem, read [SECURITY.md](../../SECURITY.md).

## If something goes wrong

<details>
<summary>The app does not get healthy</summary>

The log tells you the reason:

```bash
docker compose logs app
```

If a setting has a wrong value, the log names it.

</details>

<details>
<summary>How do I go back to the old release?</summary>

[Restore the backup](backup-and-restore.md#restore-a-backup) that you made before
the update. An older release cannot open a database that a newer release changed,
so the old `compose.yaml` alone is not sufficient.

</details>

<details>
<summary>The version did not change</summary>

Look in `.env`. If a line starts with `TIDYNOTEBOOK_IMAGE`, it holds the app at
one release. Remove the line, or
[name the new release](published-images.md#pin-the-image-by-its-digest) in it.

</details>
