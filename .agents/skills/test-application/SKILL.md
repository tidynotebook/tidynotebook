---
name: test-application
description: Starts one fresh local Docker deployment and checks changed behavior in a browser. Use for local application testing and screenshots.
---

# Test application

Use the committed worktree. The fixed Compose project is `notesapp-local`.
Stop an older local core application before starting this one.
Keep unrelated projects and remote hosts outside this task.

Create local secrets and Compose settings:

```sh
set -e
mkdir -p .local-app
sudo tools/ops/create-secrets.sh "$PWD/.local-app/secrets"
cat > .local-app/compose.env <<EOF
NOTESAPP_ORIGIN=http://localhost:3000
NOTESAPP_BIND_HOST=127.0.0.1
NOTESAPP_PORT=3000
NOTESAPP_IMAGE=notesapp-local:latest
NOTESAPP_SECRETS_DIR=$PWD/.local-app/secrets
NOTESAPP_DATABASE_DIR=$PWD/.local-app/unused-database
NOTESAPP_STORAGE_DIR=$PWD/.local-app/unused-storage
NOTESAPP_BREACH_CHECK=off
NOTESAPP_PUSH_VAPID_PUBLIC_KEY=$(sudo cat "$PWD/.local-app/secrets/push_vapid_public_key")
NOTESAPP_PUSH_SUBJECT=mailto:owner@example.com
EOF
tools/local/build-image.sh
docker compose --env-file .local-app/compose.env -p notesapp-local -f docker-compose.yml -f compose.local.yaml -f docker/compose.web-push.yaml down --volumes --remove-orphans
docker compose --env-file .local-app/compose.env -p notesapp-local -f docker-compose.yml -f compose.local.yaml -f docker/compose.web-push.yaml up --no-build -d --wait
```

The helper loads the image into Docker. Pass a tag to test an image without starting Compose.
All worktrees share a dedicated BuildKit container and a native layer cache in
`$XDG_CACHE_HOME/tidynotebook/docker/native` (default `~/.cache/tidynotebook/docker/native`).
The helper uses `flock` when available. On hosts without it, run one build at a time.
The builder targets at most 10 GiB of cache and 20 GiB of free disk space.
An active build can use more. To reclaim space between builds, run
`docker buildx prune --builder notesapp-local-v0351 --keep-storage 10gb`.
This command keeps the host native cache. You can remove that directory separately
to reclaim its space. The next build can then compile the libraries again.

The local override replaces host data mounts with disposable named volumes.
The deployment uses the production image, entry point, migrations, and health check.
On a later run, reuse the secret files and settings. The volume reset still gives fresh data.

Create the first account. The command asks for its password:

```sh
docker compose --env-file .local-app/compose.env -p notesapp-local -f docker-compose.yml -f compose.local.yaml -f docker/compose.web-push.yaml exec app node /app/server/dist/cli/bootstrap.js --email owner@example.com
```

Open `http://localhost:3000` in the available browser tool.
Sign in and drive the exact changed behavior. Check errors and the server result.
Inspect screenshots of each changed screen in light and dark.
Keep screenshots in `.local-app/`. Attach them to the PR with the available
attachment tool or the optional `tools/pr-screenshots.mjs` uploader.

Stop the deployment and remove its data after merge:

```sh
docker compose --env-file .local-app/compose.env -p notesapp-local -f docker-compose.yml -f compose.local.yaml -f docker/compose.web-push.yaml down --volumes --rmi all --remove-orphans
```
