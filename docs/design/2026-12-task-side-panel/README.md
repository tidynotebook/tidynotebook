# Task side panel: design for owner review

Status: approved by the owner on 2026-12-09, with the decisions and review fixes below. Tracker: T-152.

Change on 2026-12-10: at the owner's request, a single click on a row now only selects the task, and a double click opens the editor. On touch, a tap selects and a double tap opens the editor. This replaces the one-click edit in "2. Edit flow". See [PR 940](https://github.com/tidynotebook/tidynotebook/pull/940).

## Problem

Owner feedback:

1. When the owner edits a task, the right side panel opens and hides the task.
2. The side panel must stay open on wide screens. On short widths it stays
   collapsed, and the person opens it by hand.
3. The task title stays in the main area. No field shows in two places. The
   side panel holds the rare, more complex fields.

What the current code does (source `f895eee1c`, screenshots in `current/`):

- A click on a row opens "Task details" in the side region. A double click
  opens the inline editor in the row. Both show at the same time, so title,
  description, deadline, repeat, priority and assignee show twice
  (`current/desktop-*-3-edit.png`).
- The side region docks only when the main column can keep the 640 px note
  measure next to the left sidebar (304 px) and the side region (288 px), so
  at about 1296 px or more. Below that, it opens as an overlay that covers the
  list and the selected task (`current/laptop-*-2-details.png`, 1100 px).
- Below the drawer width (tablet and phone), details open as a sheet, and
  double click does not edit (`current/tablet-*`, `current/phone-*`).
- The side region exists only while a task is selected, so the header button
  goes away when nothing is selected. It cannot be "persistent".

## Decisions

### 1. Fields: one place each

| Main area (edit in place) | Side panel only                       |
| ------------------------- | ------------------------------------- |
| Complete check            | Repeat rule                           |
| Title                     | Reminders (list, add, remove)         |
| Description               | Source link                           |
| Deadline (date and time)  | Facts: workspace, added by, completed |
| Priority                  |                                       |
| Assignee                  |                                       |

- The row menu keeps Copy link, Move and Delete. The side panel has no second
  menu with the same actions.
- The row and the editor show small marks for repeat, reminders and source
  link (icon and short value, as now). A mark is not a field: a click moves
  focus to that field in the side panel and opens the panel when it is
  collapsed.
- The quick add parser still reads typed repeat words ("every monday"). That
  is text input, not a second field.

### 2. Edit flow

- One click on a row opens the editor in place and selects the task. The side
  panel shows the same task. Nothing covers the row.
- A click on the complete check, the row menu, a mark or a link does not open
  the editor. On touch, a tap opens the editor but not the on-screen keyboard.
  A tap on a field puts the caret there.
- The list is not a list of buttons, because marks are buttons in the row. It
  is a list with roving focus: arrow keys move between rows, and Enter or F2
  opens the editor of the focused row.
- Escape order: first an open picker or menu closes. Then the editor closes,
  and the task stays selected, so the side panel keeps its fields. Then the
  selection clears.
- Changes save on their own, with no Save or Cancel. Text fields save on blur
  and after a short pause in typing, not on each key. An empty title on blur
  keeps the old title. When a save fails, the draft stays and the current
  error state shows.
- After Add in the new task form, the new task is selected, so a wide screen
  shows it in the panel at once.
- A delete of the selected task clears the selection, the panel shows the
  empty state, and focus goes to the next row.
- A deep link (`/tasks/<list>/<task>`) selects the task and scrolls to it. It
  does not open the editor. On medium and phone widths the panel stays
  collapsed.

### 3. Widths

The rule uses the free width of the main column, not a device type. The
minimum main width is 520 px for task lists and the note measure (640 px plus
gutters) for notes.

| Band   | Example     | Default      | Open by hand                                                     |
| ------ | ----------- | ------------ | ---------------------------------------------------------------- |
| Wide   | 1280 px     | Docked, open | Hide and show with the header button                             |
| Medium | 768 to wide | Collapsed    | Docks; the left sidebar goes to its rail or drawer to make space |
| Phone  | below 768   | Collapsed    | Sheet at about half height; the task stays visible above it      |

- The band comes from the real free main width, with the left sidebar as it
  is (open, rail or hidden). With the default widths and the left sidebar
  open, a 1280 px laptop keeps all three columns.
- When the window crosses a band, the selection, the open editor and an unsaved
  draft stay.
- Medium: when the panel docks and the left sidebar goes to its rail, a close
  of the panel puts the left sidebar back to its last state.
- The side panel never shows as an overlay on top of the list again.

### 4. Open and close by hand

- Header button (right of Search): always present on task and note screens at
  all widths, also with no selection. On a phone with no selection, the sheet
  shows the empty message. Accessible name "Show the side panel" or "Hide the
  side panel", `aria-expanded`, `aria-controls`, tooltip with the shortcut.
- Shortcut: Cmd or Ctrl + Shift + \ (the left sidebar uses Cmd or Ctrl + \).
  The command palette keeps "Show or hide the side panel".
- "More details" button in the editor on medium and phone widths, where the
  panel is collapsed.
- The width separator stays. Drag to resize; drag to the edge to hide.

### 5. No task selected

The panel shows "No task is selected" and "Select a task to see its repeat
rule, reminders and source link.", and the shortcut that shows or hides the
panel. The owner chose this over a list summary, because the left sidebar
already shows the counts.

### 6. Keyboard focus and accessibility

- Docked panel: a complementary landmark. Its visible heading matches its name
  ("Task details" or "Note outline"). It is not modal. A selection does not move focus into it.
- "More details", a mark, or the shortcut moves focus to the first field (or
  the field of the mark). Escape in the panel returns focus to the editor field
  when the editor is open, else to the task row.
- Phone sheet: modal dialog with focus trap, close button, Escape, and focus
  return to "More details". The editor stays visible above the sheet but is
  inert while the sheet is open. Touch targets 44 px.
- Marks are buttons, for example "Repeat, every week. Show in side panel."
- No slide animation with reduced motion.

### 7. Memory

- One device setting, as now (`notesapp.sideRegion` in local storage): width
  and open or hidden. Task and note screens share it.
- The setting applies to the wide band only. A hide or show in the wide band
  is kept. Medium and phone always start collapsed, and an open by hand there
  is not kept: it lasts until the person leaves the screen. A short window then never opens
  the panel by surprise.
- The selected task stays in the address (`/tasks/<list>/<task>`), as now.

### 8. Notes

The note outline and the links to the note use the same rules and the same
button, shortcut and memory. On a wide screen the outline stays open. On a
medium width it is collapsed and docks when opened. On a phone it opens as a
sheet. Only the minimum main width differs (the note measure).

## Mockups

`mockup.html` (open from disk; `?f=<frame>` shows one frame). Rendered with
the Default theme in light and dark under `mockups/`:

| Frame | Width   | Content                                         |
| ----- | ------- | ----------------------------------------------- |
| D1    | 1280 px | No selection, panel open with its empty state   |
| D2    | 1280 px | Task open in place, panel with the rare fields  |
| D3    | 1280 px | Panel hidden by hand, edit in place still works |
| N1    | 1280 px | Note with the outline: same rules               |
| T1    | 820 px  | Collapsed by default, "More details" in editor  |
| T2    | 820 px  | Opened by hand: docked, the list gets narrower  |
| P1    | 390 px  | Phone: edit in place                            |
| P2    | 390 px  | Phone: "More details" sheet at half height      |

P2 shows the sheet opened from "More details". The header button stays at all
widths (Decision 4), also on a phone.

## Owner decisions

1. Repeat stays in the side panel only. The row and editor mark opens the
   panel and moves focus to the field. The quick add parser keeps the repeat
   words.
2. The editor saves on each change, with no Save or Cancel (see Edit flow).
3. The empty panel shows the short message.
4. The new task form keeps only the main fields. After Add, the new task is
   selected. On medium and phone widths, "More details" in the editor opens
   the panel.
5. An open by hand in the medium band is not kept.
6. The phase 2 PR commits this README, `mockup.html` and `mockups/`. The
   before screenshots go in the PR body, not in the repository.

## Not in scope

Calendar screen, the task list layout and the row design, the Completed list.
No new dependency.
