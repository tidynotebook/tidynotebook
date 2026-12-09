# Manual browser tests

Run these tests by hand. CI does not run them. Use the disposable deployment
from the test-application skill for tests that use the app. Build the packages
and install Chromium first.

```sh
pnpm build
pnpm exec playwright-core install chromium
export BROWSER_TEST_ORIGIN=http://localhost:3000
```

Set `PLAYWRIGHT_MODULE` to use a different Playwright Core installation.
Set `BROWSER_TEST_STATE` to a Playwright storage state for a signed-in
account. You can sign in with agent-browser and use `state save` to save it.
For tests that need a workspace fixture, set `BROWSER_TEST_FIXTURE` to a
JSON file with a `workspaceId` and a `files` array. Each entry needs a
`fileId`. Set `BROWSER_TEST_DISPLAY_NAME` to the account name and
`BROWSER_TEST_TREE_NOTE` to the name of a note in the sidebar when the test
checks these labels.

## Account and workspace tests

- `sign-in-validation.ts` checks form and server validation on sign-in.
- `notice-lifecycle.ts` checks notice streams across navigation, copied
  tabs and new notes. Set `NOTICE_TEST_POSTGRES_CONTAINER` if the disposable
  Postgres container has a name other than `notesapp-local-postgres-1`.
- `workspace-collaboration.ts` checks access changes, live editing, saved
  versions and recovery when a member loses access.
- `collaboration-actions.ts` checks invitations, member actions, access
  limits, the workspace switcher, presence, and keyboard focus in notices.
- `remote-caret.ts` checks caret placement with two accounts on desktop
  and phone. It uses agent-browser by default. Set `REMOTE_CARET_ENGINE=webkit`
  to use Playwright WebKit.

Run each file with `node tests/browser/<file>.ts`. Bootstrap
`owner@example.com` for the notice and collaboration tests. Set
`BROWSER_TEST_PASSWORD` to the bootstrap password if it differs from the
default in `account-fixture.ts`. The tests create and remove their own data.

## Phone input and navigation

Use the signed-in storage state and workspace fixture. The phone sheet
keyboard test needs at least one note and a folder in the workspace.

- `pnpm test:browser:drawer` checks drawer gestures, rail navigation and
  action menus.
- `pnpm test:browser:drag` checks drag and scroll gestures in a phone sheet.
- `pnpm test:browser:sheets` checks phone sheet focus, keyboard insets
  and return to the previous view.
- `node tests/browser/scroll-edges.ts` checks scroll cues in the drawer and
  settings.
- `node tests/browser/lazy-surfaces.ts` checks that action menus and settings
  load on demand while the page and focus stay in place.
- `node tests/browser/settings-rows.ts` checks the right edges in Profile,
  the scroll area during editing, the icons beside a long folder value, and
  the invite menu icon and touch target on a phone. Set `BROWSER_TEST_SESSION`
  to an agent-browser session signed in as a test workspace owner and set
  `SETTINGS_WORKSPACE_ID` to that workspace ID.

## Tasks and notifications

Use a signed-in agent-browser session and a disposable workspace.
`task-input.ts` checks the task composer, keyboard input and saved dates
and priorities. `task-side-panel.ts` checks the task side panel at 1280,
1000, 820 and 390 px: the bands, the stored choice in the wide band only,
the order of Escape, focus after More details and after a mark, a deep link,
a touch tap and the deletion of the selected task. `ntfy-settings.ts` checks
topic suggestions, saving a channel, editing it and restoring focus.

```sh
export BROWSER_TEST_SESSION=task-review
export TASK_WORKSPACE_ID=workspace-id
node tests/browser/task-input.ts
node tests/browser/task-side-panel.ts
node tests/browser/ntfy-settings.ts
```

## Notes, tables and Find

`published-overflow.ts` publishes a synthetic note in a disposable workspace.
It checks that long words, URLs and inline code wrap at 360, 390, 768 and
1440 px, including in deep lists, quotes, tasks, and footnotes. It checks that
a wide image and diagram fit the note and that tall math remains visible.
The test uses Tab and the arrow keys to reach and scroll wide code, front
matter, diagram source, formulas, and tables.
Bootstrap `owner@example.com` as for the account tests. The script uses
agent-browser and removes the workspace when it finishes.

```sh
BROWSER_TEST_ORIGIN=http://localhost:3000 \
PUBLISHED_OVERFLOW_OUTPUT=.local-app/screenshots/published-overflow \
node tests/browser/published-overflow.ts
```

`PUBLISHED_OVERFLOW_OUTPUT` is optional.

`inline-math.ts` uses the browser Vite configuration shown below. It checks
that inline math in the editor and template preview stays on the same line
when it fits, gains a tab stop when it overflows, and updates when the
viewport changes. It also checks the tab order around a linked formula.

```sh
BROWSER_TEST_ORIGIN=http://127.0.0.1:3019 node tests/browser/inline-math.ts
```

`tablet-layout.ts` checks the toolbar and sidebar at 768, 820, 1024, and
1180 px in portrait and landscape. It checks keyboard focus across a resize,
the phone drawer, both desktop panels, dark mode, and Chrome at 200% page zoom.
Use a plain-text note and signed-in browser state from a disposable account
with default panel widths, the sidebar expanded, and the theme set to System.
The test opens and closes its own Chrome sessions.

```sh
BROWSER_TEST_ORIGIN=http://localhost:3000 \
BROWSER_TEST_STATE=.local-app/review-session.json \
TABLET_NOTE_PATH='/w/<workspace>/notes/<note>' \
node tests/browser/tablet-layout.ts
```

Set `TABLET_LAYOUT_OUTPUT` to save screenshots.

`note-scroll.ts` checks a long note with real touch and mouse input at 320,
390 and 1440 px in light and dark mode. Phone checks include a reduced height
for the keyboard. The editor must stay on screen, scroll after input, and
reach the end. Use a disposable account and a note that exceeds one screen:

```sh
BROWSER_TEST_ORIGIN=http://localhost:3000 \
BROWSER_TEST_STATE=.local-app/review-session.json \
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
BROWSER_TEST_ORIGIN=http://localhost:3000 \
BROWSER_TEST_STATE=.local-app/review-session.json \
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
BROWSER_TEST_ORIGIN=http://localhost:3000 \
BROWSER_TEST_STATE=.local-app/review-session.json \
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

Then run the check:

```sh
BROWSER_TEST_ORIGIN=http://127.0.0.1:3019 \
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
BROWSER_TEST_ORIGIN=http://127.0.0.1:3019 \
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
BROWSER_TEST_ORIGIN=http://127.0.0.1:3019 \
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
BROWSER_TEST_ORIGIN=http://127.0.0.1:3019 \
node tests/browser/search-vertical-cases.ts
```

`SEARCH_CASES_OUTPUT` selects the evidence directory.
