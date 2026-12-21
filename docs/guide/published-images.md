# Releases and images

Each release of Tidy Notebook is one Git tag, one image and one Compose file.
Run the newest release, and upgrade as [Upgrade](self-hosting.md#upgrade)
states.

## Release names

| Item                       | Form                     | Example                                                                                |
| -------------------------- | ------------------------ | -------------------------------------------------------------------------------------- |
| Git tag                    | `v` and the version      | `v0.38.23`                                                                             |
| Image                      | The version, with no `v` | `ghcr.io/tidynotebook/tidynotebook:0.38.23`                                            |
| Compose file of a release  | A release asset          | `https://github.com/tidynotebook/tidynotebook/releases/download/v0.38.23/compose.yaml` |
| Compose file of the newest | A release asset          | `https://github.com/tidynotebook/tidynotebook/releases/latest/download/compose.yaml`   |

There is no `latest` image tag and no tag for a minor version. Older `latest`
tags stay on their old images. Only the newest release gets fixes, also for a
security problem. See [SECURITY.md](../../SECURITY.md#supported-versions).

A new minor version, such as `0.39.0`, can change the database or a setting. Its
release notes have an **Operator changes** section.

## Supported platforms

Each image has native `linux/amd64` and `linux/arm64` builds. Docker selects
the one for your host. On amd64, the CPU must have SSE4.2. On macOS, use Docker
Desktop. On Windows, use Docker Desktop with WSL2 and Linux containers. Remove
an old `DOCKER_DEFAULT_PLATFORM=linux/amd64` line from `.env`.

## Pin the image by its digest

A tag names a release. A digest also fixes the bytes of the image. To pin the
digest, read it, check that the release workflow of the repository built it,
and name it in `.env`:

```bash
docker buildx imagetools inspect ghcr.io/tidynotebook/tidynotebook:0.38.23
digest=sha256:<hex>
gh attestation verify "oci://ghcr.io/tidynotebook/tidynotebook@$digest" \
  --repo tidynotebook/tidynotebook &&
  echo "TIDYNOTEBOOK_IMAGE=ghcr.io/tidynotebook/tidynotebook:0.38.23@$digest" >> .env &&
  docker compose up -d
```

Set `digest` to the `Digest` value of the first command, which starts with
`sha256:`. When the check fails, `.env` does not change. Remove the
`TIDYNOTEBOOK_IMAGE` line before an upgrade, or name the digest of the new release.

The package `tidynotebook-main` holds builds of `main` for hosted use. Its images
are not releases, have no upgrade notes, and are deleted later. Do not install
them.

The image lists its sources and licenses in `/app/licenses`.
