# Which version to run

This page is for the person who runs the server. It tells you which release
to install and how often to upgrade.

## Run the newest release

Install the newest release on the
[Releases](https://github.com/tidynotebook/tidynotebook/releases) page. GitHub
marks it **Latest**. Each release is a stable release. There are no beta,
nightly or long-term support releases.

Only the newest release and the `main` branch get fixes. An older release
gets no fix, also for a security problem. See
[SECURITY.md](../../SECURITY.md#supported-versions).

Do not run `main` on a server. It can contain changes that are not released.

## Tags

| Item                   | Form                        | Example                                     |
| ---------------------- | --------------------------- | ------------------------------------------- |
| Git tag of a release   | `v` and the version         | `v0.38.16`                                  |
| Image tag on `ghcr.io` | The version, with no `v`    | `ghcr.io/tidynotebook/tidynotebook:0.38.16` |
| Image digest           | `sha256:` and 64 characters | Use the value in the release manifest       |

Each release has one image tag and one image digest. There is no `latest`
tag and no tag for a minor version, such as `0.38`, for new releases.
Earlier `latest` aliases stay at their old images. They do not follow new
releases.

Select the image by its digest, not by its tag. A digest fixes the image
bytes. [Published images](published-images.md) gives the commands that check
the digest against the release.

## How often releases come

The project is young and releases often. The version starts with `0.`, and
releases came from September 2026, often more than one on a day. A new minor
version, such as `0.38.0`, can change the database or a setting. A patch
version, such as `0.38.16`, usually fixes problems.

You do not need to install each release.

## How often to upgrade

- Upgrade at least one time each month.
- Upgrade soon after a release that has a **Security** section in its notes.
- Upgrade when a release has a fix or a feature that you need.

You can go from your release to the newest release in one upgrade. Before
you start, read the notes of each release between the two. Do the steps of
each **Operator changes** section, and the steps in [Upgrade](upgrade.md)
that name a release. Make and verify a backup first.

## Get told about new releases

On the GitHub page of the repository, select **Watch**, then **Custom**,
then **Releases**. GitHub then tells you about each new release. Security
advisories are on the **Security** tab of the repository.

## Before you upgrade

1. Read the release notes. The **Operator changes** section tells you what
   to do on the server.
2. Make and verify a backup. See [Backup and restore](backup-and-restore.md).
3. Follow [Upgrade](upgrade.md). It also tells you how to go back.
