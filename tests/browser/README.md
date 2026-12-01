# Browser checks

## UI audit

Use the fresh Docker deployment from the test-application skill. Enable Web
Push, set `NOTESAPP_MCP_ORIGIN` to the app origin and configure the test billing
portal as in `ui-audit/deployment.sh`. Bootstrap `owner@example.com` with the
display name Alex Morgan and set `UI_AUDIT_PASSWORD` to the bootstrap password
if it differs from the CI fixture password.

```sh
pnpm build
pnpm exec playwright-core install --only-shell chromium
pnpm test:ui-audit
```

The command seeds the workspace with the public API and runs all four modes.
It writes one PNG and JSON file for each capture under `.local-app/ui-audit/`.
It fails for a new fault or a baseline entry that no longer occurs. Remove an
entry when its fault is fixed. Each entry names the finding that justifies it.

Use `--reuse-fixture --mode phone-dark --state settings-add-channel` to repeat
one capture from the same deployment. The fixture and sign-in state stay under
`.local-app/`. CI uploads the captures and reports.

On the seeded deployment, run `pnpm test:ui-audit --self-test` to check
the eight CSS faults against the real application. Each case must add
a finding of the expected rule. CI saves the changed captures and reports
under `self-test/`. Numeric measurements are part of each baseline key.

After a fresh UI audit, run the existing checks on the same deployment.
The command uses disposable data and saves the result of each check in
`.local-app/ui-audit/legacy/results.tsv`. A check with expected failures
names its finding IDs. The run fails when it sees a new or changed finding,
an expected finding is missing, or the check stops before reporting its findings.
Each run saves its captures and logs in a new directory under `legacy/`.
`legacy/latest-run.txt` gives its name.

```sh
pnpm exec playwright-core install chromium
export AGENT_BROWSER_EXECUTABLE_PATH
AGENT_BROWSER_EXECUTABLE_PATH=$(node --input-type=module -e 'import { chromium } from "playwright-core"; process.stdout.write(chromium.executablePath())')
pnpm exec bash tests/browser/ui-audit/legacy.sh
```

## Existing checks

`touch-typography.ts` checks the deployed application at 320 and 390 px, in
light and dark mode, with `hasTouch` and `isMobile` enabled. It reads every
visible UI text node and field, checks the shared touch combinations, compares
field labels with field text, and checks the title hierarchy and control layout.
Note text in the editor is outside this UI scale.

Build the packages first. Use a local Playwright Core installation and Chromium:

```sh
PLAYWRIGHT_MODULE=/absolute/path/to/playwright-core/index.mjs \
UI_AUDIT_ORIGIN=http://localhost:3517 \
UI_AUDIT_STATE=.local-app/review-session.json \
UI_AUDIT_FIXTURE=.local-app/review-fixture.json \
pnpm test:browser:type
```

The state file is a Playwright storage state for a signed-in local test account.
The fixture file holds `workspaceId` and `files` (each with a `fileId`). It names
the existing design review corpus: Personal, Projects, and Templates folders,
with seven templates including Meeting and Empty. The script changes only local
form drafts. Browser responses supply disposable keys, apps, Trash entries,
and published links. No server settings or note content are changed.

Results are in `.local-app/text-roles-results.json`. Screenshots are in
`.local-app/screenshots/text-roles-*.png`. Any invalid combination, unequal touch
field size, inverted title, or layout error fails the command.

DS1 also uses `DS1_AUDIT=1` to check typed component padding, parent gaps,
row symmetry, optical slots, fields and controls on every review screen.
`DS1_CAPTURE=/absolute/output/path` records screenshots and semantic geometry
for comparison with `compareSurface` in `symmetry.ts`. Set `TOUCH_WIDTHS` to
`1440,390,320` to include both pointer densities. `UI_AUDIT_ASSETS` can name
a local web asset build for source checks before the single Docker build.
Omit it when checking the deployed image.

`content-parity.ts` checks selected rail and navigation surfaces, outline indent
slots, word count placement and page list content edges at both pointer densities.
It also checks that a row fill and hit area extend into the page gutter.
Parity records include the painted surface, current state and visible content
position, so unchanged wrapper boxes cannot hide these regressions.

Set `HOVER_AUDIT=1` with the review screen audit to hover each visible control
and check positive, symmetric padding between its content and its fill.

`note-scroll.ts` checks a long note with real touch and mouse input at 320,
390 and 1440 px in light and dark mode. Phone checks include a reduced height
for the keyboard. The editor must stay on screen, scroll after input, and
reach the end. Use a disposable account and a note that exceeds one screen:

```sh
PLAYWRIGHT_MODULE=/absolute/path/to/playwright-core/index.mjs \
UI_AUDIT_ORIGIN=http://localhost:3517 \
UI_AUDIT_STATE=.local-app/review-session.json \
SCROLL_NOTE_PATH=/w/<workspace>/notes/<note> \
node tests/browser/note-scroll.ts
```

The test reads the note and saves screenshots in `.local-app/screenshots/`.

`table-layout.ts` checks a table in the editor and its published
page at 320, 390, and 1440 px, in light and dark mode. Run it with a Weight-style
table and with a long fixture that has compact empty cells, short rows, rows
without edge pipes, and a long cell below the first viewport. `TABLE_FIXTURE_PATH`
names a JSON file with the fixture Markdown in `text`.

The check measures browser text independently of the implementation. Columns stay within the readable floor and the measured content cap.
It also checks row height, page containment, stable tracks after scrolling,
typing, undo, cell navigation, reachable table ends, and keyboard access to the
reader scroll area. Set `TABLE_WIDE_READER_PATH` to a published table with many columns
to check horizontal scroll and keyboard scroll. Screenshots go to `.local-app/screenshots/`.

```sh
PLAYWRIGHT_MODULE=/absolute/path/to/playwright-core/index.mjs \
UI_AUDIT_ORIGIN=http://localhost:3000 \
UI_AUDIT_STATE=.local-app/review-session.json \
TABLE_FIXTURE_PATH=.local-app/table-fixture.json \
TABLE_NOTE_PATH=/w/<workspace>/notes/<note> \
TABLE_READER_PATH=/published/<token> \
node tests/browser/table-layout.ts
```

`note-outline.ts` checks a synthetic 7,183-word note with 42 headings. It
checks the initial open, levels 1 to 6, navigation near the end, outline
scrolling, edits, code fences, empty text, note switching, and reload. It uses
both themes at desktop and phone widths. The current layout hides the outline
on phones; the check confirms that behavior and tests document updates there.
Use two disposable notes. The script replaces their text.

```sh
PLAYWRIGHT_MODULE=/absolute/path/to/playwright-core/index.mjs \
UI_AUDIT_ORIGIN=http://localhost:3000 \
UI_AUDIT_STATE=.local-app/review-session.json \
OUTLINE_NOTE_PATH=/w/<workspace>/notes/<note> \
OUTLINE_OTHER_PATH=/w/<workspace>/notes/<other-note> \
node tests/browser/note-outline.ts
```

Results, the safe test note, and screenshots stay in `.local-app/`. After a
build, run `node tools/performance/outline.ts` to measure the initial parse,
50 edits, and cache reuse for 38,400 and 960,000 characters. This measures
outline work alone. It does not measure React rendering or editor layout.

`table-viewport.ts` checks the real editor component with synthetic long notes.
It observes DOM updates and frames during fast vertical leave/reentry, then
checks input-free settled intervals. A known table must not return to fallback
tracks. First-ever body-only visibility is checked separately. Container and
font-size changes, passive horizontal position, edits/history and table/note
replacement use the same editor instance.

Build the packages from the repository root before starting the fixture:

```sh
pnpm build
```

Serve the fixture with the browser Vite configuration from the repository:

```sh
pnpm --filter @notesapp/web exec vite ../.. --config vite.browser.config.ts --host 127.0.0.1 --port 3019
```

Then run with the existing Playwright installation:

```sh
PLAYWRIGHT_MODULE=/absolute/path/to/playwright-core/index.mjs \
UI_AUDIT_ORIGIN=http://127.0.0.1:3019 \
node tests/browser/table-viewport.ts
```

`TABLE_VIEWPORT_OUTPUT` selects the evidence directory. This component check
uses no account, server write or Docker service. It is separate from production
stack checks.

`search-table-reveal.ts` checks Find in wide tables with the real editor
component. Find keeps the focus in its own field, and the selected match, which
Replace acts on, must still show inside its own table. The check moves to
matches on both sides of a table, between tables and far down the note, and
backwards across the wrap. A wheel pan must win until the next match. Every
other table keeps its own offset, and the page never moves sideways. It also
checks Show replace, the replace key, Replace, Undo and Redo, a zero width
match, and a closed and opened panel. A match across cells must show every
rendered part when it fits the table, in both directions and from a far
offset. A wider match, and one across rows, shows where it starts. Serve the fixture as for
`table-viewport.ts` and run:

```sh
PLAYWRIGHT_MODULE=/absolute/path/to/playwright-core/index.mjs \
UI_AUDIT_ORIGIN=http://127.0.0.1:3019 \
node tests/browser/search-table-reveal.ts
```

`SEARCH_TABLE_OUTPUT` selects the evidence directory.

`search-vertical-reveal.ts` checks that Find scrolls the text to a match that
ends on hidden table syntax, such as the pipe at the end of a row. Each case
starts from where the person is, with no row placed first: a far jump with
and without the replace row, a wrap from the end of the note, a visible end,
a zero width match, a match across rows, Next and Previous through four
tables, a wheel that keeps its offset, and Replace with Undo and Redo. The
rendered text of the match must sit inside the editor and the visible area,
inside its table and clear of the find card, at 1440, 390 and 320 px and in
a short browser window, in light and dark. Serve the fixture as for
`table-viewport.ts` and run:

```sh
PLAYWRIGHT_MODULE=/absolute/path/to/playwright-core/index.mjs \
UI_AUDIT_ORIGIN=http://127.0.0.1:3019 \
node tests/browser/search-vertical-reveal.ts
```

`SEARCH_VERTICAL_OUTPUT` selects the evidence directory.

`search-vertical-cases.ts` runs the vertical cases one by one and reports each:
a short match at the foot of a row taller than the editor, an empty match on
hidden syntax, the head of a distant range across rows, a delimiter row, rows
with no text, a replace onto a distant delimiter row, a far range across text
the editor has not drawn, a new query during a reveal, a table-aware caller
that asks for each alignment, a box that scrolls on both axes around the
editor, a wheel, and destruction after a reveal measurement. The destruction
check waits for the measure and its microtask queue, with a deadline. It does
not prove cancellation during every later grid retry. Known limits and measure
warnings print as `LIMIT` lines and are saved in `observations.json`. They are
diagnostics, separate from the assertions in `results.json`.

```sh
PLAYWRIGHT_MODULE=/absolute/path/to/playwright-core/index.mjs \
UI_AUDIT_ORIGIN=http://127.0.0.1:3019 \
node tests/browser/search-vertical-cases.ts
```

`SEARCH_CASES_OUTPUT` selects the evidence directory.

## Frame notices

`notice-alignment.ts` compares both edges of the update and storage notices
with the note text and All notes columns. It uses the audit session,
workspace and note. It supplies a waiting service worker and a denied
storage state in the browser.

## Workspace collaboration

Use a disposable Docker deployment with the bootstrap owner. The collaboration
audit creates its own member accounts, notes and workspaces and removes them
when it finishes, including after a failed check. It uses real mouse and touch
contexts and covers the Settings actions, join routes, note actions, presence,
History, status messages and toasts. Note actions uses the 390 × 844 and
320 × 700 viewports for the fit check and a shorter viewport for the scroll cue.

```sh
DS1_AUDIT=1 HOVER_AUDIT=1 TOUCH_WIDTHS=1440,390,320 \
UI_AUDIT_ORIGIN=http://10.20.30.30:3000 \
COLLABORATION_AUDIT_OUTPUT=.local-app/collaboration-design \
node tests/browser/spacing-audit.ts
```

The command writes one JSON report per audit in the output directory, plus PNG
and geometry files for each screen. To run one measurement alone, set
`COLLABORATION_AUDIT=1` and run `settings-symmetry.ts`, `touch-typography.ts`
or `content-parity.ts` with the same origin and viewport settings.

`remote-caret.ts` checks remote carets with two accounts in a disposable
deployment. Bootstrap `owner@example.com` with the collaboration fixture
password first. Build the workspace packages and run
`node tests/browser/remote-caret.ts` to use agent-browser. The test opens a
desktop session and a 390 by 844 touch session. It checks the caret against
the text and saves light and dark screenshots in `.local-app/screenshots/`.
Set `REMOTE_CARET_ENGINE=webkit` and `PLAYWRIGHT_MODULE` to run the same
checks with Playwright WebKit.

## Wide touch density

Run the density check with agent-browser and a signed-in test account. The
workspace must have two or more notes in the same date group and two or more
visible rows in the sidebar tree.

```sh
UI_AUDIT_STATE=.local-app/review-session.json \
UI_AUDIT_WORKSPACE=workspace-id \
pnpm test:browser:density
```

The check measures the distance between rows and the account button height on
a tablet, a phone and a desktop.

`task-input.ts` uses a signed-in agent-browser session and a disposable workspace.
It types a task with a weekday and a priority, keeps the weekday with the
keyboard, and checks the title and priority of the saved task.

```sh
UI_AUDIT_SESSION=task-review TASK_WORKSPACE_ID=<workspace-id> node tests/browser/task-input.ts
```
