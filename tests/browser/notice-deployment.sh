#!/usr/bin/env bash
set -euo pipefail

settings="${RUNNER_TEMP:?Set RUNNER_TEMP to the CI temporary directory}/notice-test.env"
secrets="$RUNNER_TEMP/notice-test-secrets"
compose=(docker compose --env-file "$settings" -p notesapp-notice-test -f docker-compose.yml -f compose.local.yaml -f docker/compose.web-push.yaml)

case "${1:-}" in
  up)
    umask 077
    sudo tools/ops/create-secrets.sh "$secrets"
    cat > "$settings" <<ENV
NOTESAPP_IMAGE=notesapp-notice-test:ci
NOTESAPP_ORIGIN=http://localhost:3000
NOTESAPP_SECRETS_DIR=$secrets
NOTESAPP_DATABASE_DIR=$RUNNER_TEMP/notice-test-database
NOTESAPP_STORAGE_DIR=$RUNNER_TEMP/notice-test-storage
NOTESAPP_BREACH_CHECK=off
NOTESAPP_PUSH_VAPID_PUBLIC_KEY=$(sudo cat "$secrets/push_vapid_public_key")
NOTESAPP_PUSH_SUBJECT=mailto:owner@example.com
ENV
    "${compose[@]}" up --no-build -d --wait
    printf '%s' "${UI_AUDIT_PASSWORD:-Workspace notes test 2026!}" |
      "${compose[@]}" exec -T -e NOTESAPP_BOOTSTRAP_PASSWORD_FILE=/dev/stdin app \
        node /app/server/dist/cli/bootstrap.js --email owner@example.com
    ;;
  down)
    if [[ -f "$settings" ]]; then
      "${compose[@]}" down --volumes --remove-orphans
    fi
    ;;
  *) printf 'Use up or down.\n' >&2; exit 2 ;;
esac
