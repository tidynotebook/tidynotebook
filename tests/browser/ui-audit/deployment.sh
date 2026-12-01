#!/usr/bin/env bash
set -euo pipefail

settings="${RUNNER_TEMP:?Set RUNNER_TEMP to the CI temporary directory}/ui-audit.env"
secrets="$RUNNER_TEMP/ui-audit-secrets"
override="$RUNNER_TEMP/ui-audit-portal.yaml"
compose=(docker compose --env-file "$settings" -p notesapp-ui -f docker-compose.yml -f compose.local.yaml -f docker/compose.web-push.yaml -f "$override")

case "${1:-}" in
  up)
    umask 077
    sudo tools/ops/create-secrets.sh "$secrets"
    openssl rand -hex 32 | sudo tee "$secrets/operator_token" >/dev/null
    sudo chown 10001:10001 "$secrets/operator_token"
    sudo chmod 600 "$secrets/operator_token"
    cat > "$override" <<ENV
services:
  app:
    secrets:
      - operator_token
secrets:
  operator_token:
    file: $secrets/operator_token
ENV
    cat > "$settings" <<ENV
NOTESAPP_IMAGE=notesapp-ui:ci
NOTESAPP_ORIGIN=http://localhost:3000
NOTESAPP_PORT=3000
NOTESAPP_BIND_HOST=127.0.0.1
NOTESAPP_SECRETS_DIR=$secrets
NOTESAPP_DATABASE_DIR=$RUNNER_TEMP/ui-audit-database
NOTESAPP_STORAGE_DIR=$RUNNER_TEMP/ui-audit-storage
NOTESAPP_BREACH_CHECK=off
NOTESAPP_MCP_ORIGIN=http://localhost:3000
NOTESAPP_OPERATOR_TOKEN_FILE=/run/secrets/operator_token
NOTESAPP_ACCOUNT_PORTAL_URL=https://example.invalid/billing
NOTESAPP_PUSH_VAPID_PUBLIC_KEY=$(sudo cat "$secrets/push_vapid_public_key")
NOTESAPP_PUSH_SUBJECT=mailto:owner@example.com
ENV
    "${compose[@]}" up --no-build -d --wait
    printf '%s' "${UI_AUDIT_PASSWORD:-Workspace notes test 2026!}" |
      "${compose[@]}" exec -T -e NOTESAPP_BOOTSTRAP_PASSWORD_FILE=/dev/stdin app \
        node /app/server/dist/cli/bootstrap.js --email owner@example.com --name 'Alex Morgan'
    ;;
  down)
    if [[ -f "$settings" ]]; then
      "${compose[@]}" down --volumes --remove-orphans
    fi
    ;;
  *) printf 'Use up or down.\n' >&2; exit 2 ;;
esac
