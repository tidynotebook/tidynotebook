# Daily notes and templates

Keep one note for each day, and reuse text that you write often. Open the note
of a day from the calendar, and let a template add the date and the time.

## Open the note for today

1. Select **Calendar** at the left edge.
2. Select **Open today's note** above the month.

The app makes a note with the date as its name, for example `2026-10-01`. It is
in the folder **Daily notes**.

To open another day, select the day in the calendar. If the day has no note,
the app makes one. A dot marks each day that has a note.
If you can only read the workspace, the app makes no note and tells you so.

When two devices make the note of the same day before they sync, the second note
gets a number, for example `2026-10-01 2`. A message tells you, and **Open**
shows you this note.

To read your daily notes one after the other, open the menu of the note and
select **Previous daily note** or **Next daily note**. Days without a note are
skipped. You can also select **Search** and type `previous` or `next`.

To see today's note each time you open the app, open **Settings**, then
**General**. Set **Open first** to **Today's daily note**.

The panel on the right shows the to-dos that are due on the day of the note. In
the note of today, it also shows the to-dos that are late. See
[Make a to-do from a note](tasks.md#make-a-to-do-from-a-note).

To add a line to today's note from a script or a phone shortcut, see
[Add a line to a note](api.md#add-a-line-to-a-note).

## Reuse text with a template

A template is a normal note in the folder **Templates**.

1. **Make the template**

   Make a folder with the name `Templates`. Add a note to it, and write the text
   that you want to reuse.

2. **Put it in another note**

   Open the other note and put the cursor where the text must go. Select
   **Search**, type `template`, and select **Insert from template**.

3. **Choose the template**

   Select its name. The text appears in your note.

To use a different folder, open **Settings**, then **Templates**.

## Start each daily note from a template

Open **Settings**, then **Daily notes**, and select **Template**. Choose a note
from your templates folder. Each new daily note now starts with its text.

## Add the date and the time

Write these in a template. The app replaces them when you use the template:

- `{{date}}` becomes the date, such as `2026-10-01`.
- `{{time}}` becomes the time, such as `18:04`.
- `{{title}}` becomes the name of the note.

In a daily note, `{{date}}` is the day of that note.

You can choose how the date looks. Write a colon and the parts that you want:

- `{{date:D MMMM YYYY}}` becomes `1 October 2026`.
- `{{date:dddd}}` becomes `Thursday`.
- `{{time:h:mm A}}` becomes `6:04 PM`.

## Change the name or the folder of daily notes

Open **Settings**, then **Daily notes**:

- **Folder** is where new daily notes go.
- **Name format** is how the date looks in the name. Use `YYYY`, `MM` and `DD`.
  A `/` makes a folder. For example, `YYYY/MM/YYYY-MM-DD` puts each month in its
  own folder.

These settings are for the open workspace. If you rename or move a daily note,
the calendar does not show it as the note of that day.

## All date and time parts

The examples are for Friday 4 September 2026 at 18:04:09.

- **Year:** `YYYY` is `2026`, and `YY` is `26`.
- **Quarter:** `Q` is `3`.
- **Month:** `MMMM` is `September`, `MMM` is `Sep`, `MM` is `09`, `M` is `9`.
- **Day of the month:** `DD` is `04`, `D` is `4`, `Do` is `4th`.
- **Day of the week:** `dddd` is `Friday`, `ddd` is `Fri`, `dd` is `Fr`, `d` is
  `5`. Sunday is `0`.
- **Hour:** `HH` and `H` are `18`, `hh` is `06`, `h` is `6`.
- **Minute:** `mm` is `04`, and `m` is `4`.
- **Second:** `ss` is `09`, and `s` is `9`.
- **Morning or afternoon:** `A` is `PM`, and `a` is `pm`.

Put other words in square brackets, for example `[Journal] YYYY-MM-DD`.
