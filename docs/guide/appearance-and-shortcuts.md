# Appearance and shortcuts

Change how the app looks, and work faster with the keyboard. Choose light or
dark mode, make your own theme, and install the app on your computer or phone.

## Change the colours

Open **Settings**, then **Appearance and editor**:

- **Mode** is **Light**, **Dark** or **System**. **System** does the same as your
  device.
- **Theme** is the set of colours. Select one to use it. **High contrast** has the
  strongest text and lines, for a bright room or for tired eyes.
- **Accent** is the colour of buttons, links and check marks. **Theme colour** is
  the colour that comes with the theme. **Black and white** makes the buttons black
  or white. To use a colour of your own, select **Your colour**. The app makes the
  colour lighter or darker where it is hard to read.
- **Space between rows** changes how near the rows of the sidebar, the notes and the
  tasks are: **Compact**, **Standard** or **Roomy**. On a touch screen the rows keep
  their size.

The change applies immediately. Your other devices follow it, until you change
the colours on them.

To change the mode quickly, open the account menu at the top right and select
**Theme**.

## Make notes easier to read

Open **Settings**, then **Appearance and editor**, and go to **Note text**:

- Select a typeface: **Sans**, **Serif**, **Easy to read** or **Mono**. **Easy to
  read** has letters that are hard to confuse with each other.
- **Text size** makes the text of a note larger or smaller. The menus and the
  sidebar keep their size.
- **Line width** sets the longest line of a note on a wide screen. **Full** uses all
  the space.

The change applies immediately. It changes only what you see and what you print. It
does not change the note or a published page.

A device follows the settings of your account until you change them on that
device. After that, the device keeps its own settings. So your phone can have
larger text than your computer.

To go back, select **Use the defaults**.

## Install the app

You can use the app in a browser tab. If you install it, it gets its own icon and
window.

- **On a computer:** open the app in Chrome or Edge. Select the install icon in
  the address bar.
- **On an iPhone or iPad:** open the app in Safari. Select the share button, then
  **Add to Home Screen**.
- **On Android:** open the app in Chrome. Open the browser menu and select the
  option to install it or add it to the Home screen.

### Start from the icon

With the app installed from Chrome or Edge, hold its icon on a phone, or
right-click it on a computer. The menu has **New note**, **New task**,
**Today's note** and **Search**. **New note** asks before it makes the note.

### Send something to the app

The installed app is in the share menu of an Android phone. Share text, a link,
images or a text file from another app, and select Tidy Notebook. The app shows
what arrived. Change the name or the text, then select one of these:

- **New note** makes a note.
- **Add to today's note** puts the text at the end of your
  [daily note](daily-notes.md).
- **New task** opens a new task with the name and the text.
- **Discard** deletes the item.

If an image is too large or damaged, the page names it and saves the other images.
If a note cannot hold any of the files, the page names them and shows only
**Discard**.

Nothing is saved before you select one. The item waits on this device with your
changes, also when you are offline, and a message in the app reminds you of it.
Images need a connection when you save them. One item can have 50 files, and the
items that wait can have 100 MB together. If an item is larger, the app tells
you and keeps the items that wait already.

An item belongs to the account that was signed in when it arrived. No other
account on the device can see it. When you sign out while an item waits, the app
asks if it must keep the item for your next sign-in or remove it. If an item
arrives while nobody is signed in, the app asks the next person if the item is
theirs before it shows the item.

On a computer, you can also open a `.md` or `.txt` file from your disk with the
installed app. The app makes a copy as a note and does not change the file.

An iPhone, an iPad and Firefox do not give these functions to web apps.

## Use the keyboard

On a Mac, press <kbd>Cmd</kbd> in place of <kbd>Ctrl</kbd>.

- <kbd>Ctrl + P</kbd>: search for notes, tasks and actions
- <kbd>Ctrl + Alt + N</kbd>: make a new note
- <kbd>Ctrl + F</kbd>: find words in the open note
- <kbd>Ctrl + B</kbd> and <kbd>Ctrl + I</kbd>: bold and italic
- <kbd>Ctrl + K</kbd>: add a link
- <kbd>Ctrl + 1</kbd>, <kbd>Ctrl + 2</kbd> and <kbd>Ctrl + 3</kbd>: headings
- <kbd>Ctrl + Enter</kbd>: set or clear a checkbox in a note
- <kbd>Ctrl + Shift + Enter</kbd>: make a task from a line of a note
- <kbd>Ctrl + &#92;</kbd>: show or hide the sidebar
- <kbd>Ctrl + ,</kbd>: open Settings

To see all the shortcuts, press <kbd>Ctrl + /</kbd>. You can search in the list.

## Check your spelling

Your browser puts a line below words that it does not know. The settings of your
browser choose the language.

To stop this, open **Settings**, then **Appearance and editor**, and turn off
**Check spelling**.

## See the reading time

The word count is in the panel beside a note. To also see how long the note takes
to read, open **Settings**, then **Appearance and editor**, and turn on **Show the
reading time**. This choice is for the device that you use. A note of less than
115 words shows no reading time.

## See the number of notes in a folder

Open **Settings**, then **Appearance and editor**, and turn on **Show the number
of notes in folders**. Each folder in the sidebar then shows its number of notes,
with the notes of the folders below it. This choice is for the device that you
use.

## Make your own theme

1. Open **Settings**, then **Appearance and editor**. Select a theme that is
   close to what you want.
2. Select **Export theme file**. Your browser downloads a JSON file.
3. Open the file in a text editor, and change the `name` and the colours.
   Colours look like this: `#1f2328`.
4. Select **Import theme file** and choose your file. Then select your theme in
   the list.

The file can have a `light` part, a `dark` part or both. In each part, `tokens`
has the colours of the app, and `syntax` has the colours of code.

If a colour is missing or a text is hard to read, the app does not import the
file. It shows a list of what to correct.
