#!/usr/bin/env bash
set -euo pipefail

output="${UI_AUDIT_OUTPUT:-.local-app/ui-audit}/legacy"
fixture="${UI_AUDIT_FIXTURE:-.local-app/ui-audit-fixture.json}"
export UI_AUDIT_ORIGIN="${UI_AUDIT_ORIGIN:-http://localhost:3000}"
export PLAYWRIGHT_MODULE="$PWD/node_modules/playwright-core/index.mjs"
export UI_AUDIT_STATE="$(dirname "$fixture")/ui-audit-session.json"
export UI_AUDIT_FIXTURE="$fixture"
export UI_AUDIT_DISPLAY_NAME='Alex Morgan' UI_AUDIT_TREE_NOTE='Launch plan'
export UI_AUDIT_WORKSPACE_NAME=Studio
export TZ=UTC
mkdir -p "$output/notes"
shopt -s nullglob
copy_screenshots() {
  if (( $# )); then cp -- "$@" "$output/notes/"; fi
}
summary="$output/results.tsv"
failed=0
printf 'Check\tResult\tFinding\n' > "$summary"
run() {
  local name=$1 duration=$2 expectation=${3:-} finding
  local log="$output/$name.log"
  local -a status
  {
    timeout "$duration" node "tests/browser/$name.ts" 2>&1 | tee "$log"
    status=("${PIPESTATUS[@]}")
  } || true
  if (( status[1] == 0 )); then
    if [[ $expectation == expected-failure ]]; then
      if finding=$(timeout 10s node tests/browser/ui-audit/legacy-expected.ts "$name" "${status[0]}" "$log"); then
        printf '%s\texpected-failure\t%s\n' "$name" "$finding" >> "$summary"
        return
      fi
    elif (( status[0] == 0 )); then
      printf '%s\tpassed\t\n' "$name" >> "$summary"
      return
    fi
  fi
  printf '%s\tfailed\t\n' "$name" >> "$summary"
  failed=1
}

export SCROLL_NOTE_PATH OUTLINE_NOTE_PATH OUTLINE_OTHER_PATH TABLE_NOTE_PATH TABLE_READER_PATH TABLE_FIXTURE_PATH
SCROLL_NOTE_PATH=$(jq -er .long "$fixture")
OUTLINE_NOTE_PATH="$SCROLL_NOTE_PATH"
OUTLINE_OTHER_PATH=$(jq -er .ideas "$fixture")
TABLE_NOTE_PATH=$(jq -er .table "$fixture")
TABLE_READER_PATH=$(jq -er .reader "$fixture")
TABLE_FIXTURE_PATH="$(dirname "$fixture")/table-fixture.json"
jq -e '{text: .tableText}' "$fixture" > "$TABLE_FIXTURE_PATH"
run note-scroll 90s
run table-layout 90s
run note-outline 90s
copy_screenshots .local-app/screenshots/{note-scroll,table-editor,table-reader,note-outline}-*.png

export UI_AUDIT_WORKSPACE TASK_WORKSPACE_ID UI_AUDIT_SESSION UI_AUDIT_NOTE
UI_AUDIT_WORKSPACE=$(jq -er .workspaceId "$fixture")
UI_AUDIT_NOTE=$(jq -er .planId "$fixture")
TASK_WORKSPACE_ID="$UI_AUDIT_WORKSPACE"
UI_AUDIT_SESSION=ci-ntfy-settings
close_session() {
  timeout 15s agent-browser --session "$UI_AUDIT_SESSION" close
}
trap close_session EXIT
timeout 25s agent-browser --session "$UI_AUDIT_SESSION" --state "$UI_AUDIT_STATE" open "$UI_AUDIT_ORIGIN"
run ntfy-settings 75s
run task-input 100s
close_session
trap - EXIT
run wide-touch-density 90s
run remote-caret 120s
copy_screenshots .local-app/screenshots/remote-caret-*.png

run phone-sheet-drag 90s
run notice-alignment 90s
timeout 30s node tests/browser/ui-audit/legacy-fixture.ts
UI_AUDIT_SESSION="$UI_AUDIT_STATE" run core-design-audit 90s expected-failure
run lazy-surfaces 120s expected-failure
S2_SCREENSHOTS="$output/scroll-edges" run scroll-edges 180s expected-failure
UI_AUDIT_RESULTS="$output/touch-typography.json" run touch-typography 6m expected-failure
COLLABORATION_AUDIT_OUTPUT="$output/spacing-audit" run spacing-audit 12m expected-failure
run phone-sheet-keyboard 130s
run phone-drawer 110s
run sidebar-symmetry 110s
export S2_SCREENSHOTS="$output/settings" CONTENT_CAPTURE="$output/content"
run settings-symmetry 150s
run content-parity 150s
run workspace-collaboration 180s
copy_screenshots .local-app/screenshots/*.png

export UI_AUDIT_ORIGIN=http://127.0.0.1:3019
export TABLE_VIEWPORT_OUTPUT="$output/table-viewport"
export SEARCH_TABLE_OUTPUT="$output/search-table"
export SEARCH_CASES_OUTPUT="$output/search-cases"
export SEARCH_VERTICAL_OUTPUT="$output/search-vertical"
timeout 7m pnpm --filter @notesapp/web exec vite ../.. --config vite.browser.config.ts --host 127.0.0.1 --port 3019 > "$output/vite.log" 2>&1 &
vite_pid=$!
trap 'kill "$vite_pid" 2>/dev/null || true' EXIT
curl --silent --show-error --fail --output /dev/null --max-time 20 --retry 8 --retry-connrefused \
  "$UI_AUDIT_ORIGIN/tests/browser/fixtures/table-viewport.html"

run table-viewport 90s
run search-table-reveal 90s
run search-vertical-cases 90s
run search-vertical-reveal 110s
exit "$failed"
