# Search

Find a note, a to-do or an action from one place. Search works without a
connection too, and you can find and replace words in the open note.

## Find something

1. Select **Search** at the top of the page, or press <kbd>Ctrl + P</kbd>
   (<kbd>Cmd + P</kbd> on a Mac).
2. Type a few words.
3. Select a result, or press <kbd>Enter</kbd> to open the first one. With a
   keyboard, you can type in the note at once.

Notes with all your words in the name come first. Then come the other notes: a
word in a heading counts more than a word in the text. When two notes match
alike, the one that you opened or changed last comes first. To-dos show when
your words are in the name or the description.

Before you type, search lists the notes that you opened last. So press
<kbd>Ctrl + P</kbd> and then <kbd>Enter</kbd> to go back to the note before.

Search looks in the open workspace only. To look in another workspace, open
that workspace first.

## Do something from search

Search also runs actions. Type what you want to do, for example:

- `new note`
- `publish`
- `template`
- `theme`

Type the words in any order, or the first letters of the words: `nn` finds
**New note**. An action with a shortcut shows its keys.

## Do something with a note in the list

1. Move to the note with the arrow keys, and press <kbd>Tab</kbd>. With a mouse
   or on a phone, select the button with three dots at the end of the row.
2. Select **Open in a new tab**, **Copy link**, **Rename**, **Move to folder** or
   **Version history**.

To go back to the list, press <kbd>Backspace</kbd> in the empty field. To open a
note in a new tab at once, press <kbd>Ctrl + Enter</kbd>.

## Filter the notes

Type a filter in the search field, alone or with words. Search offers the
values while you type, so `in:` lists your folders and `tag:` lists your tags.
Press <kbd>Enter</kbd> to take one.

| Type this                          | To find notes                                           |
| ---------------------------------- | ------------------------------------------------------- |
| `in:Projects`                      | in a folder, or in a folder below it                    |
| `tag:idea`                         | with a tag, or with a tag below it, such as `#idea/app` |
| `is:todo`                          | with an open to-do                                      |
| `is:done`                          | with to-dos that are all done                           |
| `has:task`                         | with a to-do, open or done                              |
| `has:link`, `has:image`, `has:tag` | with a link, an image or a tag                          |
| `after:2026-05`                    | changed on or after the start of May 2026               |
| `before:2026`                      | last changed before 2026                                |
| `-"draft"`                         | without the word `draft`                                |

- Put quotes around a name with a space: `in:"Meeting notes"`.
- Put a minus before a filter to turn it around: `-in:Archive`. Before words, the
  minus needs quotes: `-"to do"`. In other places a minus is text, so you can
  search for `rm -rf` or `--force`.
- `in:Projects` finds each folder with that name. Put a slash before the name for
  the one at the top only: `in:/Projects`.
- For a date, type a year, a month, a day such as `2026-05-09`, `today`,
  `yesterday`, or a number of days such as `7d`. A day starts in the time zone of
  your account.
- Use more than one filter: `budget in:Work is:todo after:30d`. A note must
  agree with all of them.

A filter without words lists the notes that you changed last first. To see all
the filters, search for `filter` and select **Filter notes**.

Filters look at the notes on your device. Only `in:` also asks the server. Search
tells you when some notes are not on your device yet.

## See all the results

The search list shows the best notes only. To see every note, select **Show all
notes and places** under the notes.

- Each note lists the places that match. Select a place to open the note there.
  The words have a mark until you type or move the cursor.
- Select **Best match**, **Last changed** or **Name** to sort the notes.
- Type in the field of the page to change the search. The same filters work, and
  the page offers your folders and tags as buttons.
- The address keeps your search, so you can bookmark it or go back to it.
- Select **Save this search** to keep a search that you use often.

A saved search shows under **Favourites** at the top of the sidebar, on all your
devices. Select it to run the search again on the notes that you have now. To
give it a name of your own, open its menu and select **Rename**. See
[Keep favourites at the top](notes-and-folders.md#keep-favourites-at-the-top).

## Get better results

- Type the start of a word. `plan` also finds `planning`.
- Type the words in any order. `trip lisbon` also finds `Lisbon trip`.
- Put quotes around words that must stand together, such as `"slow is smooth"`.
- Type a symbol as it is in the note, such as `c++`, `#project` or `→`.
- Do not worry about accents. `cafe` also finds `café`.
- Do not worry about a small typing error. `kichen` also finds `kitchen`, when
  almost no note has the word as you typed it.

Search works without a connection. It then looks at the notes and to-dos that
are on your device.

## Find words in one note

1. Open the note and press <kbd>Ctrl + F</kbd> (<kbd>Cmd + F</kbd> on a Mac).
2. Type the words.
3. Press <kbd>Enter</kbd> to go to the next match, or <kbd>Shift + Enter</kbd>
   to go back.

To replace words, press <kbd>Ctrl + H</kbd> (<kbd>Cmd + Option + F</kbd> on a
Mac). The find bar also has buttons for **Match case**, **Whole word** and
**Regular expression**.
