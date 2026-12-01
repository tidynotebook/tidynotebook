#!/usr/bin/env bash
set -euo pipefail

output="${UI_AUDIT_OUTPUT:-.local-app/ui-audit}/legacy"
fixture="${UI_AUDIT_FIXTURE:-.local-app/ui-audit-fixture.json}"
export UI_AUDIT_ORIGIN="${UI_AUDIT_ORIGIN:-http://localhost:3000}"
export PLAYWRIGHT_MODULE="$PWD/node_modules/playwright-core/index.mjs"
export UI_AUDIT_STATE="$(dirname "$fixture")/ui-audit-session.json"
export SCROLL_NOTE_PATH OUTLINE_NOTE_PATH OUTLINE_OTHER_PATH TABLE_NOTE_PATH TABLE_READER_PATH TABLE_FIXTURE_PATH
SCROLL_NOTE_PATH=$(jq -er .long "$fixture")
OUTLINE_NOTE_PATH="$SCROLL_NOTE_PATH"
OUTLINE_OTHER_PATH=$(jq -er .ideas "$fixture")
TABLE_NOTE_PATH=$(jq -er .table "$fixture")
TABLE_READER_PATH=$(jq -er .reader "$fixture")
TABLE_FIXTURE_PATH="$(dirname "$fixture")/table-fixture.json"
jq -e '{text: .tableText}' "$fixture" > "$TABLE_FIXTURE_PATH"
mkdir -p "$output/notes"
timeout 90s node tests/browser/note-scroll.ts
timeout 90s node tests/browser/table-layout.ts
timeout 90s node tests/browser/note-outline.ts
cp .local-app/screenshots/{note-scroll,table-editor,table-reader,note-outline}-*.png "$output/notes/"

export UI_AUDIT_WORKSPACE TASK_WORKSPACE_ID UI_AUDIT_SESSION
UI_AUDIT_WORKSPACE=$(jq -er .workspaceId "$fixture")
TASK_WORKSPACE_ID="$UI_AUDIT_WORKSPACE"
UI_AUDIT_SESSION=ci-ntfy-settings
close_session() {
  timeout 15s agent-browser --session "$UI_AUDIT_SESSION" close
}
trap close_session EXIT
timeout 25s agent-browser --session "$UI_AUDIT_SESSION" --state "$UI_AUDIT_STATE" open "$UI_AUDIT_ORIGIN"
timeout 75s node tests/browser/ntfy-settings.ts
close_session
trap - EXIT
timeout 90s node tests/browser/wide-touch-density.ts
timeout 120s node tests/browser/remote-caret.ts
cp .local-app/screenshots/remote-caret-*.png "$output/notes/"

export UI_AUDIT_ORIGIN=http://127.0.0.1:3019
export TABLE_VIEWPORT_OUTPUT="$output/table-viewport"
export SEARCH_TABLE_OUTPUT="$output/search-table"
export SEARCH_CASES_OUTPUT="$output/search-cases"
timeout 6m pnpm --filter @notesapp/web exec vite ../.. --config vite.config.ts --host 127.0.0.1 --port 3019 > "$output/vite.log" 2>&1 &
vite_pid=$!
trap 'kill "$vite_pid" 2>/dev/null || true' EXIT
curl --silent --show-error --fail --output /dev/null --max-time 20 --retry 8 --retry-connrefused \
  "$UI_AUDIT_ORIGIN/tests/browser/fixtures/table-viewport.html"

timeout 90s node tests/browser/table-viewport.ts
timeout 90s node tests/browser/search-table-reveal.ts
timeout 90s node tests/browser/search-vertical-cases.ts
