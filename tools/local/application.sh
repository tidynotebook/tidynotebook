#!/usr/bin/env bash
set -euo pipefail

cd "$(dirname "$0")/../.."
workspace=$(pwd -P)
project=tidynotebook-local
state="$workspace/.local-app"
settings="$state/compose.env"
action="${1:---help}"

usage() {
  printf '%s\n' \
    'Usage: tools/local/application.sh start | bootstrap EMAIL | stop' \
    '  start     Build this checkout and start a fresh disposable local application.' \
    '  bootstrap Create its first account. The command asks for a password.' \
    '  stop      Stop this worktree application and remove its disposable volumes.'
}
fail() { printf '%s\n' "$1" >&2; exit 1; }

case "$action" in
  --help|-h) usage; exit 0 ;;
  start|stop) [[ $# -eq 1 ]] || fail 'Use one action.' ;;
  bootstrap) [[ $# -eq 2 && "$2" == *@* ]] || fail 'Supply the account email address.' ;;
  *) usage >&2; exit 1 ;;
esac

for variable in ${!TIDYNOTEBOOK_@} ${!NOTESAPP_@}; do unset "$variable"; done
unset POSTGRES_USER POSTGRES_DB COMPOSE_PROFILES
if command -v flock >/dev/null 2>&1; then
  lock_dir="${XDG_CACHE_HOME:-$HOME/.cache}/tidynotebook/docker"
  mkdir -p "$lock_dir"
  exec 9>"$lock_dir/application.lock"
  flock -n 9 || fail 'Another local application command is running.'
fi

endpoint="$(docker context inspect --format '{{.Endpoints.docker.Host}}')"
case "$endpoint" in
  unix://*|npipe://*) ;;
  *) fail 'The application requires a local Docker context.' ;;
esac
if [[ -n "${DOCKER_HOST:-}" && "$DOCKER_HOST" != "$endpoint" ]]; then
  fail 'DOCKER_HOST must match the local Docker context.'
fi

owners="$(
  docker ps -aq --filter "label=com.docker.compose.project=$project" |
    while IFS= read -r container; do
      [[ -n "$container" ]] || continue
      docker inspect --format '{{index .Config.Labels "com.docker.compose.project.working_dir"}}' "$container"
    done
)"
while IFS= read -r directory; do
  [[ -z "$directory" || "$directory" == "$workspace" ]] ||
    fail "Stop the local application from its worktree first: $directory"
done <<< "$owners"

compose=(
  docker compose --project-directory "$workspace" --env-file "$settings"
  -p "$project" -f docker-compose.yml -f compose.local.yaml -f docker/compose.web-push.yaml
)

case "$action" in
  start)
    if [[ "$workspace" == *"'"* || "$workspace" == *$'\n'* ]]; then
      fail 'The worktree path cannot contain an apostrophe or newline.'
    fi
    umask 077
    mkdir -p "$state"
    if [[ ! -e "$state/secrets" ]]; then
      sudo tools/ops/create-secrets.sh "$state/secrets"
    fi
    key=$(sudo cat "$state/secrets/push_vapid_public_key")
    {
      printf '%s\n' \
        'TIDYNOTEBOOK_ORIGIN=http://localhost:3000' \
        'TIDYNOTEBOOK_BIND_HOST=127.0.0.1' \
        'TIDYNOTEBOOK_PORT=3000' \
        'TIDYNOTEBOOK_IMAGE=tidynotebook-local:latest' \
        'TIDYNOTEBOOK_BREACH_CHECK=off' \
        'TIDYNOTEBOOK_PUSH_SUBJECT=mailto:owner@example.com'
      printf "TIDYNOTEBOOK_SECRETS_DIR='%s'\n" "$state/secrets"
      printf "TIDYNOTEBOOK_DATABASE_DIR='%s'\n" "$state/unused-database"
      printf "TIDYNOTEBOOK_STORAGE_DIR='%s'\n" "$state/unused-storage"
      printf 'TIDYNOTEBOOK_PUSH_VAPID_PUBLIC_KEY=%s\n' "$key"
    } > "$settings"
    tools/local/build-image.sh
    "${compose[@]}" down --volumes --remove-orphans
    "${compose[@]}" up --no-build -d --wait
    printf '%s\n' 'Create the first account with tools/local/application.sh bootstrap EMAIL.' \
      'Then open http://localhost:3000.'
    ;;
  bootstrap)
    [[ -f "$settings" ]] || fail 'Start the local application first.'
    "${compose[@]}" exec app node /app/server/dist/cli/bootstrap.js --email "$2"
    ;;
  stop)
    [[ -f "$settings" ]] || fail 'The local application settings are missing.'
    "${compose[@]}" down --volumes --remove-orphans
    ;;
esac
