# Releases and images

See how releases are named, on which computers they run, and how to fix your
server to one exact image. To install the newest release, see
[Update](update.md).

## Names

Each release has one version number, for example `0.38.40`:

| What                         | Name                                                                                   |
| ---------------------------- | -------------------------------------------------------------------------------------- |
| Release on GitHub            | `v0.38.40`                                                                             |
| Docker image                 | `ghcr.io/tidynotebook/tidynotebook:0.38.40`                                            |
| Compose file of this release | `https://github.com/tidynotebook/tidynotebook/releases/download/v0.38.40/compose.yaml` |
| Newest Compose file          | `https://github.com/tidynotebook/tidynotebook/releases/latest/download/compose.yaml`   |

Do not use the image tag `latest`. It exists, but it stays on an old release.

When the second number changes, for example from `0.38` to `0.39`, the database or
a setting can change. The notes of that release then have a part with the name
**Operator changes**.

Only the newest release gets fixes, also for security problems. See
[SECURITY.md](../../SECURITY.md#supported-versions).

## Computers that work

- **Linux:** a 64-bit computer, `amd64` or `arm64`. An `amd64` processor needs
  SSE4.2, which almost every one has.
- **Mac:** Docker Desktop.
- **Windows:** Docker Desktop with WSL2 and Linux containers.

Docker selects the correct image for your computer. If an old `.env` has the line
`DOCKER_DEFAULT_PLATFORM=linux/amd64`, remove it.

## Pin the image by its digest

A digest is a fingerprint of the image. If you name it, your server can run only
that exact image. Most people do not need this.

You need [`gh`](https://cli.github.com/), the command line tool of GitHub.

1. **Read the digest**

   ```bash
   docker buildx imagetools inspect ghcr.io/tidynotebook/tidynotebook:0.38.40
   ```

   Copy the value after `Digest`. It starts with `sha256:`.

2. **Check the image and pin it**

   Put your value in the first line. The commands make sure that the project itself
   built the image. If this check fails, nothing changes.

   ```bash
   digest=sha256:<hex>
   gh attestation verify "oci://ghcr.io/tidynotebook/tidynotebook@$digest" \
     --repo tidynotebook/tidynotebook &&
     echo "TIDYNOTEBOOK_IMAGE=ghcr.io/tidynotebook/tidynotebook:0.38.40@$digest" >> .env &&
     docker compose up -d
   ```

Before the next [update](update.md), remove the line with `TIDYNOTEBOOK_IMAGE` from
`.env`, or pin the new release in the same way.

## Other images

The package `tidynotebook-main` holds test versions for the hosted service. They
are not releases, and they are deleted later. Do not install them.

The licenses of all parts are in the image, in the folder `/app/licenses`.
