# Daily notes and templates

A daily note is one note for each day. A template is a note whose text you
insert into other notes.

## Open a daily note

Select **Calendar** in the sidebar, then select a day. If the day has no note,
the app makes one. Days with a note have a dot.

To open today's note, select **Open today's note** beside the month, or run it
from the command palette.

To open today's note when the app starts, set **Open first** to **Today's
daily note** in **Settings** > **General**.

## Set up daily notes

In **Settings** > **Daily notes**, set:

- **Template:** the note that each new daily note starts with.
- **Folder:** where daily notes go. Empty puts them at the top level.
- **Name format:** the note name, made from the date tokens below. A `/` makes
  a folder, for example `YYYY/MM/YYYY-MM-DD`.

These settings apply to the open workspace. A daily note that you rename or
move is no longer the note of its day.

## Insert a template

Templates are the notes in your template folder, **Templates** by default.
Change the folder in **Settings** > **Templates**.

1. Put the cursor where the text goes.
2. Open the command palette and select **Insert from template**.
3. Choose a template.

The app copies the text and fills the placeholders. Press **Ctrl + Z** to undo.

## Placeholders

| Placeholder          | Example for 1 October 2026 at 18:04 |
| -------------------- | ----------------------------------- |
| `{{date}}`           | `2026-10-01`                        |
| `{{date:MMMM YYYY}}` | `October 2026`                      |
| `{{time}}`           | `18:04`                             |
| `{{time:h:mm A}}`    | `6:04 PM`                           |
| `{{title}}`          | The name of the note                |

A daily note uses the date of its day. An unknown placeholder stays as text.

## Date and time tokens

The tokens are the same as in Obsidian. Put other text in square brackets, for
example `[Journal] YYYY-MM-DD`.

| Token               | Example               |
| ------------------- | --------------------- |
| `YYYY`, `YY`        | `2026`, `26`          |
| `Q`                 | `3` (quarter)         |
| `MMMM`, `MMM`       | `September`, `Sep`    |
| `MM`, `M`           | `09`, `9`             |
| `DD`, `D`, `Do`     | `05`, `5`, `5th`      |
| `dddd`, `ddd`, `dd` | `Friday`, `Fri`, `Fr` |
| `d`                 | `5` (Sunday is `0`)   |
| `HH`, `H`           | `18`                  |
| `hh`, `h`           | `06`, `6`             |
| `mm`, `m`           | `04`, `4`             |
| `ss`, `s`           | `09`, `9`             |
| `A`, `a`            | `PM`, `pm`            |

A daily note name format must have a year, a month and a day.
