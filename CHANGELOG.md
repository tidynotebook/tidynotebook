# Changelog

All notable changes to this project are recorded here.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and this project uses [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## Unreleased

### Fixed

- When you rename a note with no connection and another device moves it at that time, the note keeps the new name and the new folder. The same is true for a move with no connection and a rename on another device. Before, the older folder or the older name came back. ([PR 1562](https://github.com/tidynotebook/tidynotebook/pull/1562))

## 0.40.0 - 2027-01-02

### Added

- API keys: a key can be **Read only**. A program with such a key can read, search and export your notes and to-dos, but it cannot change anything. See [Read-only keys](docs/guide/api.md#read-only-keys). ([PR 1388](https://github.com/tidynotebook/tidynotebook/pull/1388))

### Changed

- The plugin files for Claude are now in `integrations/claude/tidy-notebook`. If you installed the plugin in Claude Code from `integrations/tidy-notebook` in this repository, install it again from the new folder. ([PR 1561](https://github.com/tidynotebook/tidynotebook/pull/1561))

### Fixed

- While you are online, a note or a folder that you rename stays in the folder where it is now, and one that you move keeps the name that it has now. Before, a slow connection or a change on another device could put the old folder or the old name back. ([PR 1555](https://github.com/tidynotebook/tidynotebook/pull/1555))
- The first letter after a tap goes to the place of the tap, also when the note still updates on a slow phone. Before, it could go to the start of the note. ([PR 1559](https://github.com/tidynotebook/tidynotebook/pull/1559))
- In Safari, text that you type at the end of the last cell of a table adds no `|` to the cell. ([PR 1559](https://github.com/tidynotebook/tidynotebook/pull/1559))
- Codex finds the server when you install the plugin from `integrations/tidy-notebook`. ([PR 1551](https://github.com/tidynotebook/tidynotebook/pull/1551))

### Operator changes

- If you use `TIDYNOTEBOOK_SMTP_URL`, the server no longer starts when `TIDYNOTEBOOK_MAIL_FROM` holds no email address. Before, the server started, but it could not send an email. Set an address, such as `notes@example.com`, or a name and an address, such as `Tidy Notebook <notes@example.com>`. ([PR 1553](https://github.com/tidynotebook/tidynotebook/pull/1553))
- If you go back to 0.39.0 after the update, that version refuses each read-only API key. The other keys still work. ([PR 1388](https://github.com/tidynotebook/tidynotebook/pull/1388))
- The Compose file names a new image of PostgreSQL 18.7. The version of the database does not change. The first `docker compose up` after the update creates the PostgreSQL container again, so the database stops for a short time. The data stays. ([PR 1556](https://github.com/tidynotebook/tidynotebook/pull/1556))

## 0.39.0 - 2027-01-02

### Added

- See the version of the app below the list of **Settings**, in the menu of your account and on the page that shows when the app does not load. Select it in **Settings** to copy it for a report of a problem. See [Find the version of the app](docs/guide/troubleshooting.md#find-the-version-of-the-app). ([PR 1543](https://github.com/tidynotebook/tidynotebook/pull/1543))
- The MCP server tells a connected AI app the version of Tidy Notebook, and the API description has the same number. From 0.39.0, the plugins have this number too. ([PR 1545](https://github.com/tidynotebook/tidynotebook/pull/1545))
- After a server is restored from a backup, devices keep their newer notes and tasks and send them again. One message tells how many. ([PR 1353](https://github.com/tidynotebook/tidynotebook/pull/1353), [PR 1358](https://github.com/tidynotebook/tidynotebook/pull/1358), [PR 1376](https://github.com/tidynotebook/tidynotebook/pull/1376))
- Divide a to-do into steps. Add them in the details of the to-do, check them off, and see in the list how many are done. A repeating to-do starts each new date with open steps. See [Divide a to-do into steps](docs/guide/tasks.md#divide-a-to-do-into-steps). ([PR 1306](https://github.com/tidynotebook/tidynotebook/pull/1306), [PR 1349](https://github.com/tidynotebook/tidynotebook/pull/1349))
- Save a search that you use often. Select **Save this search** on the search page, and open it again from **Favourites** in the sidebar. After you rename a tag, one press puts the new name into your saved searches. ([PR 1354](https://github.com/tidynotebook/tidynotebook/pull/1354), [PR 1377](https://github.com/tidynotebook/tidynotebook/pull/1377))
- Move a section, a list item or a block to a new note from the command palette. A link to the new note stays in its place. It also works without a connection. ([PR 1383](https://github.com/tidynotebook/tidynotebook/pull/1383))
- Export one folder as a ZIP file with its notes and pictures: open the menu of the folder and select **Export as ZIP**. ([PR 1386](https://github.com/tidynotebook/tidynotebook/pull/1386))
- Share a note with another app of your phone, as text or as a file, and export a note as one HTML file with its pictures. ([PR 1371](https://github.com/tidynotebook/tidynotebook/pull/1371))
- A note opens at the place where you stopped on this device. ([PR 1379](https://github.com/tidynotebook/tidynotebook/pull/1379))
- Go to the previous or the next daily note from the menu of the note or from the search. ([PR 1368](https://github.com/tidynotebook/tidynotebook/pull/1368))
- When two people change the columns of a table at the same time and it becomes plain text, **Repair this table** in the command palette makes it a table again. ([PR 1369](https://github.com/tidynotebook/tidynotebook/pull/1369))
- **Settings**, **Appearance and editor** has a switch that shows the number of notes in each folder of the sidebar. ([PR 1382](https://github.com/tidynotebook/tidynotebook/pull/1382))
- API: a program can add and change a note with plain Markdown, and move a note to Trash without its document. The guide has a complete example. ([PR 1364](https://github.com/tidynotebook/tidynotebook/pull/1364))
- API: one request adds a line to a note, to one section of it, or to the daily note of today. The guide has the commands. ([PR 1374](https://github.com/tidynotebook/tidynotebook/pull/1374))
- Rename a tag in all notes from the page **Tags**. You see first what will change, and you can undo it for 7 days. A program that uses the API can do the same. ([PR 1325](https://github.com/tidynotebook/tidynotebook/pull/1325), [PR 1338](https://github.com/tidynotebook/tidynotebook/pull/1338))
- Keep a folder read-only for AI apps. Open the menu of a folder and select **Access for AI apps**. Connected apps and API keys can still read its notes, but cannot change, move or delete them. The setting stays with the folder when you rename or move it in the app. The API has the list of these folders at `/api/workspaces/{workspaceId}/read-only-folders`, and a refused change gets the code `read_only_folder`. ([PR 1329](https://github.com/tidynotebook/tidynotebook/pull/1329), [PR 1342](https://github.com/tidynotebook/tidynotebook/pull/1342))
- Import Word documents: choose the `.docx` files. Headings, text styles, lists, tables, equations, images and footnotes come with the notes. See [Bring in your notes](docs/guide/export.md#bring-in-your-notes). ([PR 1326](https://github.com/tidynotebook/tidynotebook/pull/1326))
- Import your notes from Bear: choose the `.bear2bk` backup. TextBundle and TextPack files of other apps work too. See [Bring in your notes](docs/guide/export.md#bring-in-your-notes). ([PR 1340](https://github.com/tidynotebook/tidynotebook/pull/1340))
- Import your open to-dos from an export of Tidy Notebook, with their dates, repeats and reminders. You can import the same export again, and no to-do is there two times. See [Bring in your notes](docs/guide/export.md#bring-in-your-notes). ([PR 1336](https://github.com/tidynotebook/tidynotebook/pull/1336))
- Focus mode for a note: open Search and choose **Turn on focus mode**. The panels hide, and the text around your paragraph gets quiet. ([PR 1319](https://github.com/tidynotebook/tidynotebook/pull/1319))
- Fold a section of a note: point to a heading and select the arrow, or use the search. The text stays the same, and a print, a copy and a published page have all of it. Sections that you close stay closed when you open the note again on the same device. ([PR 1337](https://github.com/tidynotebook/tidynotebook/pull/1337), [PR 1356](https://github.com/tidynotebook/tidynotebook/pull/1356))
- A YouTube or Vimeo video in a note shows as a card with its title and a link. Type `/video`, or write `![Title](address)`. The video site knows nothing of you until you open the link. ([PR 1346](https://github.com/tidynotebook/tidynotebook/pull/1346), [PR 1347](https://github.com/tidynotebook/tidynotebook/pull/1347))
- Make a picture smaller in a note: select it and then select **Width**. The published page shows the same width. ([PR 1331](https://github.com/tidynotebook/tidynotebook/pull/1331))
- Choose the language of a code block from a list: put the cursor in the code and select the name of the language. The list also finds short names such as `js`, `ts` and `py`. On a published page, select **Wrap** to see long lines of code without a scroll to the side. ([PR 1341](https://github.com/tidynotebook/tidynotebook/pull/1341), [PR 1344](https://github.com/tidynotebook/tidynotebook/pull/1344))
- Copy, duplicate or delete a paragraph, a list item or a full section from the command palette. ([PR 1351](https://github.com/tidynotebook/tidynotebook/pull/1351))
- **Remind again** in the details of a to-do: after a reminder came, get it again in 1 hour, this evening or tomorrow morning. ([PR 1360](https://github.com/tidynotebook/tidynotebook/pull/1360))
- Restore a note from Trash without a connection. The app sends the change when you are online again. ([PR 1321](https://github.com/tidynotebook/tidynotebook/pull/1321))
- The reading time of a note, after the word count. Turn it on in **Settings**, then **Appearance and editor**. ([PR 1319](https://github.com/tidynotebook/tidynotebook/pull/1319))
- API: after a server is restored from a backup, the sync feed can tell a client that the server no longer has the history of its cursor (`cursorMark` and `history_replaced`), and a signed-in app can make a lost workspace again with its ID. ([PR 1330](https://github.com/tidynotebook/tidynotebook/pull/1330), [PR 1339](https://github.com/tidynotebook/tidynotebook/pull/1339))
- AI apps can now list the tags of a workspace and find the notes of one tag, with the MCP tools `list_tags` and `list_notes`. The tag `garden` also finds the notes with `garden/soil`. ([PR 1308](https://github.com/tidynotebook/tidynotebook/pull/1308))
- On a phone or a tablet, put a list item or a to-do of a note under the item above it, or move it out again, with the tools **Indent** and **Outdent** in the row of format buttons. ([PR 1300](https://github.com/tidynotebook/tidynotebook/pull/1300))
- Import your notes from Notion, Evernote, Google Keep, Markdown files, HTML pages, text files, folders and ZIP files. Open the menu of **All notes** or **Settings**, or drop the files on a folder in the sidebar. For Notion and Google Keep, choose the ZIP file that the app gives you: links, images, labels and lists come with the notes, and a Notion database becomes a table. For Evernote and HTML pages, choose the `.enex` or `.html` files: text styles, lists, tables, images, tags and tasks come with the notes. You see what comes in and what stays out before anything changes. Choose the folder, and choose if notes with a name in use come in with a new name or stay out. See [Bring in your notes](docs/guide/export.md#bring-in-your-notes). ([PR 1255](https://github.com/tidynotebook/tidynotebook/pull/1255), [PR 1275](https://github.com/tidynotebook/tidynotebook/pull/1275), [PR 1290](https://github.com/tidynotebook/tidynotebook/pull/1290))
- Tags: write `#recipe` or `#recipe/dinner` in a note, and **Tags** shows in the sidebar. It lists all tags of a workspace and the notes with each tag, also offline. While you type a tag, the app offers the tags that you have. Click a tag in a note, or press <kbd>Alt + Enter</kbd> on it, to see the notes with that tag. See [Group notes with tags](docs/guide/notes-and-folders.md#group-notes-with-tags). ([PR 1256](https://github.com/tidynotebook/tidynotebook/pull/1256), [PR 1278](https://github.com/tidynotebook/tidynotebook/pull/1278))
- Add tags and other fields at the start of a note: type `/` and choose **Properties**. The app offers your tags there, and a click on a tag shows its notes. ([PR 1281](https://github.com/tidynotebook/tidynotebook/pull/1281))
- Select more than one to-do and change them together: choose **Select** in the menu of a to-do, or hold <kbd>Ctrl</kbd> or <kbd>Cmd</kbd> and select to-dos. Then complete them, move them to another day, set their priority or move them to Trash. One **Undo** takes the change back. **Upcoming** now has a week above the list with the number of to-dos on each day. Drag a to-do to a day, or select to-dos and then the day. See [Finish, change or remove it](docs/guide/tasks.md#finish-change-or-remove-it) and [Plan your week](docs/guide/tasks.md#plan-your-week). ([PR 1279](https://github.com/tidynotebook/tidynotebook/pull/1279), [PR 1284](https://github.com/tidynotebook/tidynotebook/pull/1284))
- See every note of a search on one page, with each place that matches. Select a place to open the note there. Sort the notes by best match, last change or name. You can also filter a search by folder, tag, to-dos, contents or date, such as `budget in:Work is:todo after:30d`, and leave words out, such as `-"draft"`. The search offers your folders and tags while you type, and **Filter notes** lists all filters. See [Filter the notes](docs/guide/search.md#filter-the-notes). ([PR 1264](https://github.com/tidynotebook/tidynotebook/pull/1264), [PR 1289](https://github.com/tidynotebook/tidynotebook/pull/1289))
- See what an AI app or another connected app changed in your notes: open **Settings**, then **API keys and apps**, and select **Changes** below the app. The page shows the text before and after. Undo one note or a full day. See [See what an agent changed](docs/guide/mcp.md#see-what-an-agent-changed). ([PR 1262](https://github.com/tidynotebook/tidynotebook/pull/1262))
- See the notes that are related to the open note: select **Related notes** under **Links to this note**. ([PR 1291](https://github.com/tidynotebook/tidynotebook/pull/1291))
- Sort a table: open the menu of a column and choose **Sort A to Z** or **Sort Z to A**. ([PR 1286](https://github.com/tidynotebook/tidynotebook/pull/1286))
- **Settings**, then **Appearance and editor**, has **Space between rows**. Choose **Compact** to see more notes and to-dos at once, or **Roomy** for more space. ([PR 1261](https://github.com/tidynotebook/tidynotebook/pull/1261))
- A theme **High contrast**, light and dark, with stronger text and lines. ([PR 1266](https://github.com/tidynotebook/tidynotebook/pull/1266))
- AI apps can now read many notes at one time, only one section, or only the headings of a long note. They can open a note or a heading from its link, and they need fewer tries to change a note or to move it to a folder. ([PR 1276](https://github.com/tidynotebook/tidynotebook/pull/1276), [PR 1280](https://github.com/tidynotebook/tidynotebook/pull/1280))
- A program that uses the API can list the tags of a workspace and the notes of each tag, with `listTags` and `listTaggedNotes`. ([PR 1274](https://github.com/tidynotebook/tidynotebook/pull/1274))
- When you add a to-do, the app now reads many more words: `by Friday`, `tomorrow at 9`, `1st December`, `in 2 weeks`, `this weekend`, `tomorrow morning`, `daily`, `every Mon, Wed and Fri`, `every other Friday` and `every day for 2 weeks`. Before, it left out parts of these phrases or kept them in the name. See [More words that you can type](docs/guide/tasks.md#more-words-that-you-can-type). ([PR 1216](https://github.com/tidynotebook/tidynotebook/pull/1216))
- **Settings**, then **Appearance and editor**, has a new part **Note text**. You can choose the typeface (**Sans**, **Serif**, **Easy to read** or **Mono**), the size and the line width of your notes. The change applies immediately and does not change the note or a published page. A device downloads a typeface only after you choose it. ([PR 1224](https://github.com/tidynotebook/tidynotebook/pull/1224))
- Make a to-do from a line of a note: put the cursor on the line and press <kbd>Ctrl + Shift + Enter</kbd> (<kbd>Cmd + Shift + Enter</kbd> on a Mac). The app reads the date from the line, and the to-do has a link back to the note. The panel on the right of a note shows its to-dos, and in a daily note also the to-dos of that day. See [Make a to-do from a note](docs/guide/tasks.md#make-a-to-do-from-a-note). ([PR 1228](https://github.com/tidynotebook/tidynotebook/pull/1228))
- **Version history** now marks the versions that a connected app, for example an AI agent, made for you. Only you see the mark. It shows the name of the app while the app has access. Versions from before this release have no mark. ([PR 1230](https://github.com/tidynotebook/tidynotebook/pull/1230))
- The `/` menu in a note now has all that you can insert. New are an image, a code block, note boxes, a formula, a diagram, a divider, a footnote, a link to a note, and the date and time. Type a name to find more, such as `/python` for a block of Python code, `/h4` for a small heading, or the name of a template. Your last three choices stand at the top. In a table cell, the menu offers what fits in a cell. ([PR 1231](https://github.com/tidynotebook/tidynotebook/pull/1231))
- The app that you install from Chrome or Edge now takes text, links, images and text files from the share menu of other apps. Save an item as a note, in the note of today, or as a to-do. It works offline too, but images need a connection. When you sign out, the app asks if it must keep the items that wait. The menu of the app icon has **New note**, **New to-do**, **Today's note** and **Search**. On a computer, the installed app also opens `.md` and `.txt` files as new notes. See [Send something to the app](docs/guide/appearance-and-shortcuts.md#send-something-to-the-app). ([PR 1222](https://github.com/tidynotebook/tidynotebook/pull/1222))
- **Settings**, then **Appearance and editor**, has a new part **Accent**. Choose the colour of buttons, links and check marks, or use a colour of your own. The app keeps each colour easy to read. ([PR 1243](https://github.com/tidynotebook/tidynotebook/pull/1243))
- Favourites: put notes and folders at the top of the sidebar, in your own order, on all your devices. ([PR 1229](https://github.com/tidynotebook/tidynotebook/pull/1229))
- Highlight words in a note. Type `==important==`, or select the words and press <kbd>Cmd + Shift + H</kbd> or <kbd>Ctrl + Shift + H</kbd>. The highlight also shows on a published page, and it stays when you paste text that has one. Two equals signs directly before and after a text are now marks. The server refuses a save of a paragraph with more than 128 such marks, and its search does not find the note, until you put the paragraph in a code block. ([PR 1239](https://github.com/tidynotebook/tidynotebook/pull/1239))
- The search palette now lists the notes that you opened last and all actions with their shortcuts before you type. Press <kbd>Tab</kbd> on a note, or select its button with three dots, to open it in a new tab, copy its link, rename it, move it or see its versions. The palette finds actions with words in any order, with their first letters and with a small typing error. Press <kbd>Cmd + Alt + N</kbd> or <kbd>Ctrl + Alt + N</kbd> to make a new note. ([PR 1234](https://github.com/tidynotebook/tidynotebook/pull/1234))
- Preview a linked note without leaving the open one. Rest the pointer on the link, press and hold it on a phone, or press <kbd>Alt + Shift + Enter</kbd> with the cursor in it. ([PR 1252](https://github.com/tidynotebook/tidynotebook/pull/1252))
- Move a to-do to another day from the list: select **Reschedule** in its menu, press <kbd>T</kbd>, or swipe it to the left on a phone. Press <kbd>1</kbd> to <kbd>4</kbd> to set the priority and <kbd>Delete</kbd> to move the to-do to Trash. The message after each change, and after **Move to today**, has **Undo**. See [Finish, change or remove it](docs/guide/tasks.md#finish-change-or-remove-it). ([PR 1247](https://github.com/tidynotebook/tidynotebook/pull/1247))
- The guide has steps to connect Google Antigravity and Gemini on the web to your notes and to-dos. The plugin package now has the files that Antigravity reads. Before, Antigravity installed the package without its connection to Tidy Notebook. ([PR 1190](https://github.com/tidynotebook/tidynotebook/pull/1190))

### Changed

- A to-do opens in its place in the list. Its name, its description and its details stay where they were. Arrows show the priority: three for P1, two for P2, one for P3 and a flat line for P4. A deadline with a time for a person in a different time zone shows that zone. ([PR 1523](https://github.com/tidynotebook/tidynotebook/pull/1523))
- Show and hide a password with the eye in its field. The secrets of the mail and notification settings have it too. ([PR 1527](https://github.com/tidynotebook/tidynotebook/pull/1527))
- Change your name and the name format of daily notes directly in **Settings**. The app saves the change when you press <kbd>Enter</kbd> or leave the field, and <kbd>Esc</kbd> brings the saved value back. ([PR 1528](https://github.com/tidynotebook/tidynotebook/pull/1528))
- Text, buttons and dialogs stay in place while a page loads, and when an error or a message shows. A button keeps its width while it works. The button of the side panel is now at the left of **Search**, and **Tags** is always in the sidebar. ([PR 1516](https://github.com/tidynotebook/tidynotebook/pull/1516), [PR 1517](https://github.com/tidynotebook/tidynotebook/pull/1517), [PR 1518](https://github.com/tidynotebook/tidynotebook/pull/1518), [PR 1519](https://github.com/tidynotebook/tidynotebook/pull/1519), [PR 1520](https://github.com/tidynotebook/tidynotebook/pull/1520), [PR 1521](https://github.com/tidynotebook/tidynotebook/pull/1521), [PR 1524](https://github.com/tidynotebook/tidynotebook/pull/1524), [PR 1526](https://github.com/tidynotebook/tidynotebook/pull/1526), [PR 1529](https://github.com/tidynotebook/tidynotebook/pull/1529), [PR 1530](https://github.com/tidynotebook/tidynotebook/pull/1530), [PR 1531](https://github.com/tidynotebook/tidynotebook/pull/1531), [PR 1532](https://github.com/tidynotebook/tidynotebook/pull/1532))
- Choose any colour for a workspace. **Edit workspace** has a colour area, a slider for the hue and a field for a hex value, in place of a row of fixed colours. **Automatic** goes back to the colour that the app chooses. The API accepts a colour as `#rrggbb`. See [Workspaces](docs/guide/workspaces.md). ([PR 1534](https://github.com/tidynotebook/tidynotebook/pull/1534))
- An import has a limit of sends for each account, and the page says how long to wait. ([PR 1505](https://github.com/tidynotebook/tidynotebook/pull/1505))
- **Fold this section**, **Fold all sections** and **Open all sections** are in the search only when they change something. ([PR 1449](https://github.com/tidynotebook/tidynotebook/pull/1449))
- A published folder link follows its folder when you rename or move it. If all notes leave the folder and you put another note in it, the link closes and the app tells you. ([PR 1405](https://github.com/tidynotebook/tidynotebook/pull/1405))
- **Published links** shows when each link stops, and **Revoke** asks before it stops a link. Only owners and admins, who can publish, see the page. ([PR 1437](https://github.com/tidynotebook/tidynotebook/pull/1437))
- Pictures in a published page, an HTML file and a note from **Print note** do not have the place, the date and the other data that a camera writes. The original picture in your workspace does not change. ([PR 1392](https://github.com/tidynotebook/tidynotebook/pull/1392))
- The app uses one name for each thing: a task, a checkbox in a note, an invitation and an email. The guide uses the same words. An old sign-up link says why it does not open. ([PR 1397](https://github.com/tidynotebook/tidynotebook/pull/1397), [PR 1435](https://github.com/tidynotebook/tidynotebook/pull/1435))
- The app loads less before the first screen, and large notes with lists open faster in print, export and published pages. ([PR 1390](https://github.com/tidynotebook/tidynotebook/pull/1390), [PR 1409](https://github.com/tidynotebook/tidynotebook/pull/1409), [PR 1433](https://github.com/tidynotebook/tidynotebook/pull/1433))
- The menu of workspaces shows who shares a workspace with you, and uses the free height of the window. Texts in Trash and after you leave a workspace are clearer. ([PR 1403](https://github.com/tidynotebook/tidynotebook/pull/1403), [PR 1408](https://github.com/tidynotebook/tidynotebook/pull/1408))
- You cannot delete the last workspace in which you can write. A workspace in which you are a Viewer does not count. ([PR 1418](https://github.com/tidynotebook/tidynotebook/pull/1418))
- The editor shows a character with a backslash before it, such as `\*`, without the backslash until the cursor is beside it. ([PR 1423](https://github.com/tidynotebook/tidynotebook/pull/1423))
- In **Move to folder**, a letter goes to the next folder that starts with it. ([PR 1425](https://github.com/tidynotebook/tidynotebook/pull/1425))
- The search on the server gives almost the same notes in almost the same order as the search on your device. It now finds a word with a small typing error, a phrase in quotes and a symbol such as `c++`, and it reads filters such as `in:Work` or `is:todo`. You see this on a new device that does not have all your notes yet, and in connected apps that use `search_notes`. ([PR 1334](https://github.com/tidynotebook/tidynotebook/pull/1334))
- **Move to folder** shows the last folders that you moved something to, so you can choose one of them again fast. ([PR 1373](https://github.com/tidynotebook/tidynotebook/pull/1373))
- A printed note has bold headings, bars at quotations, colors in code and clear check marks. ([PR 1386](https://github.com/tidynotebook/tidynotebook/pull/1386))
- An empty note says how to add a block with `/` and how to link a note with `[[`, and `/template` helps you to make your first template. ([PR 1387](https://github.com/tidynotebook/tidynotebook/pull/1387))
- **Needs attention** says why the server refused a change of a to-do, for example because the to-do is in Trash or the new assignee left the workspace. ([PR 1385](https://github.com/tidynotebook/tidynotebook/pull/1385))
- API: only a signed-in person can make an API key, change an account, invite an account or change the mail settings. A script that made its own new API key must use a key from **Settings**. ([PR 1335](https://github.com/tidynotebook/tidynotebook/pull/1335))
- Long lists of to-dos answer faster to the keyboard and to clicks, and checking and selecting to-dos needs less work. ([PR 1348](https://github.com/tidynotebook/tidynotebook/pull/1348), [PR 1355](https://github.com/tidynotebook/tidynotebook/pull/1355))
- When you come back to the window, the app loads only what changed, and not the full note list again. ([PR 1324](https://github.com/tidynotebook/tidynotebook/pull/1324))
- Lists of notes by latest change load faster in large workspaces, also for AI apps and the API. ([PR 1323](https://github.com/tidynotebook/tidynotebook/pull/1323))
- The first visit loads 0.8 MB less. ([PR 1333](https://github.com/tidynotebook/tidynotebook/pull/1333))
- The app answers while you import a very long Markdown note, and you can stop an import while it adds your to-dos. ([PR 1345](https://github.com/tidynotebook/tidynotebook/pull/1345), [PR 1357](https://github.com/tidynotebook/tidynotebook/pull/1357))
- **Version history** now shows "Links updated", and no person, for a version in which the server only changed links from version 0.1.0 to the paths of their notes and files. ([PR 1314](https://github.com/tidynotebook/tidynotebook/pull/1314))
- The app opens your notes after two seconds when the connection is too slow to answer, and also when the server is not available. ([PR 1242](https://github.com/tidynotebook/tidynotebook/pull/1242))
- **Needs attention** now shows the name of the to-do and what you changed. ([PR 1288](https://github.com/tidynotebook/tidynotebook/pull/1288))
- Move a full section, a line of a paragraph, a quote, a table or its row with <kbd>Alt + Up</kbd> and <kbd>Alt + Down</kbd>, or with the arrow buttons above the note. Before, only an item of a list moved as a whole. ([PR 1268](https://github.com/tidynotebook/tidynotebook/pull/1268))
- The format buttons above a note stand in groups, and on many phones you can see that the row scrolls. ([PR 1272](https://github.com/tidynotebook/tidynotebook/pull/1272))
- The list of the notes that you opened last, and the open and empty folders of the sidebar, now belong to one account. A sign-out removes them from the device. ([PR 1273](https://github.com/tidynotebook/tidynotebook/pull/1273), [PR 1277](https://github.com/tidynotebook/tidynotebook/pull/1277))
- <kbd>Backspace</kbd> directly after words that the app marked in the name of a to-do now takes the mark away and keeps the words. Before, it deleted the words. ([PR 1216](https://github.com/tidynotebook/tidynotebook/pull/1216))
- Search now puts the note that you look for first. A word in the name or in a heading counts more than a word in the text, a rare word counts more than a common one, and of two equal notes the one that you opened or changed last comes first. Search also finds a word with a small typing error, words in any order, words without their accents, and words in quotes that stand together. Before, the matches in the text came in the order of their folders. The answer from this device is faster, and the later answer of the server no longer moves the results. ([PR 1223](https://github.com/tidynotebook/tidynotebook/pull/1223))
- When you type for a long time with no pause, the app now also sends your words to the server about each 10 seconds. Before, it waited for a pause. ([PR 1238](https://github.com/tidynotebook/tidynotebook/pull/1238))
- **All notes** and the folders now open from your device at once, also on a slow connection. ([PR 1236](https://github.com/tidynotebook/tidynotebook/pull/1236))
- The side sheet of a phone now slides up, folder arrows turn, and switches move. The reduced motion setting of your system stops this. ([PR 1254](https://github.com/tidynotebook/tidynotebook/pull/1254))
- The app starts with less code. Sync and themes load right after the first screen. ([PR 1226](https://github.com/tidynotebook/tidynotebook/pull/1226))
- A note is now easier to read. A heading has more space above it and stays near its own text, a list has more space between its lines, and a table has thin lines in place of a dark grid. Published notes show the same tables and lists. The lines between the sidebar, the note and the side panel are lighter, and the count of due tasks is no longer red. ([PR 1214](https://github.com/tidynotebook/tidynotebook/pull/1214))
- The dialog **Sign out every other device?** now says that connected apps stay connected, and where to disconnect one. The guide says that a new password disconnects all of them. ([PR 1204](https://github.com/tidynotebook/tidynotebook/pull/1204))
- Each published link now needs a password, for a note and for a folder. A published link without a password is closed and shows that it is not available, also for its images. To share the note again, publish it with a password. **Published links** shows which links are closed. An API request `createPublishedLink` without `password` now gets status 400. The MCP tool `publish_note` is no longer in the tool list, because an AI app cannot set a password. An AI app that still calls it gets a message to publish in the app. ([PR 1192](https://github.com/tidynotebook/tidynotebook/pull/1192))
- The page that asks for the password of a published link now says that it is the password of the shared page and not of an account. It has the link **Report this page**. ([PR 1192](https://github.com/tidynotebook/tidynotebook/pull/1192))
- When you open **Publish** for a note or a folder that has an earlier link without a password, the app now tells you that the link is closed. Publish again and send the new link. ([PR 1198](https://github.com/tidynotebook/tidynotebook/pull/1198))
- An API key no longer opens **Billing**. Only a browser session opens it. ([PR 1186](https://github.com/tidynotebook/tidynotebook/pull/1186))

### Fixed

- <kbd>Esc</kbd> no longer leaves the app after you open a to-do by its link and then select a different to-do. ([PR 1120](https://github.com/tidynotebook/tidynotebook/pull/1120))
- A click or tap in the text of a note that is not ready yet is no longer lost: the cursor goes to that place when the note is ready. On a phone, a to-do that you close no longer stays in the address of the page. ([PR 1122](https://github.com/tidynotebook/tidynotebook/pull/1122))
- On a phone, a sheet slides up when it opens. Before, it came into its place at once. ([PR 1522](https://github.com/tidynotebook/tidynotebook/pull/1522))
- A note that you only open and read shows no Markdown signs. They show when you click or tap in the text, move the cursor or type. One and two `#` signs beside a heading are larger. ([PR 1544](https://github.com/tidynotebook/tidynotebook/pull/1544))
- In a table, each cell starts on the first line of its row, and a column has room for its longest word, such as `Deadline`. In Safari and on an iPhone, the columns also get their width when a font loads late. ([PR 1544](https://github.com/tidynotebook/tidynotebook/pull/1544))
- A long word or address at the start of a heading, a quote, a list item or a paragraph starts on the first line, also when it is bold or a link. ([PR 1544](https://github.com/tidynotebook/tidynotebook/pull/1544))
- The sender name of the mail settings keeps words in parentheses, such as `Notes (Team)`. Before, the emails came without them. ([PR 1547](https://github.com/tidynotebook/tidynotebook/pull/1547))
- On a phone, a swipe on the list of notes closes the sidebar, and a page scrolls again after you go back. ([PR 1525](https://github.com/tidynotebook/tidynotebook/pull/1525))
- The last words that you type stay when you reload the page immediately after, and the server gets them, and a new name of the note, when the note opens again. ([PR 1121](https://github.com/tidynotebook/tidynotebook/pull/1121), [PR 1503](https://github.com/tidynotebook/tidynotebook/pull/1503))
- The text of a note stays in place when you put the cursor in a list item, a task, a quote or a heading, or select it. A selected list keeps its numbers, bullets and check boxes, a selected bold word or link keeps its look, and a copy still takes the Markdown. In a heading, **Home** goes to the start of the words first, and a second press goes before the `#` marks. ([PR 1535](https://github.com/tidynotebook/tidynotebook/pull/1535))
- On a phone, a crossed cloud beside the menu button shows that the device is offline. Before, you had to open the sidebar to see it. ([PR 1539](https://github.com/tidynotebook/tidynotebook/pull/1539))
- The Markdown signs at the cursor, such as `#`, `**` and `[[`, are easier to read in each theme. ([PR 1538](https://github.com/tidynotebook/tidynotebook/pull/1538))
- On a Mac, **Cmd + Backspace** deletes only the row that you see, also in a list item that wraps, and leaves no part of a Markdown sign. ([PR 1538](https://github.com/tidynotebook/tidynotebook/pull/1538))
- A new reminder at a fixed time starts with the next time that is not over. Before, the form could open with an error. ([PR 1537](https://github.com/tidynotebook/tidynotebook/pull/1537))
- The times in **Version history**, in the changes of a connected app and on the page for an item that another app shares to Tidy Notebook have 24 hours, as in the details of a task. ([PR 1537](https://github.com/tidynotebook/tidynotebook/pull/1537))
- When a note got a newer version at the same time, **Version history** adds it to the list, compares the open version with it and says that you must select **Restore** again. If the newer version does not load, the message has **Try again**. If the note went to **Trash**, the message says that it can be there. Before, it said that the device tries again, but it did not. ([PR 1537](https://github.com/tidynotebook/tidynotebook/pull/1537))
- The address `/tasks` opens **Today**. Before, it showed **Page not found**. ([PR 1537](https://github.com/tidynotebook/tidynotebook/pull/1537))
- **Trash** has **Try again** when the list does not load, and a folder that did not lose its read-only mark no longer moves the list in **Settings**. ([PR 1537](https://github.com/tidynotebook/tidynotebook/pull/1537))
- On the pages for a missing or deleted note, the buttons are on the line of the title. On a phone, they start where the title starts, and they use more lines when the text is large. ([PR 1537](https://github.com/tidynotebook/tidynotebook/pull/1537))
- In **Edit workspace**, the message of a failed save goes away when you change the colour. ([PR 1537](https://github.com/tidynotebook/tidynotebook/pull/1537))
- The clear button of a search field has the colour of the app. A link in a page footer, such as **Source code**, stays on one line. ([PR 1537](https://github.com/tidynotebook/tidynotebook/pull/1537))
- A message in the sidebar, such as **No notes yet.**, has the same space at its sides as the rows. In **Published links** and **Version history**, the result of **Revoke** and **Restore** shows at the bottom of the page and no row moves. In **Trash**, a failed action shows there too. ([PR 1536](https://github.com/tidynotebook/tidynotebook/pull/1536))
- **Published links** reads the list again when the connection returns. ([PR 1536](https://github.com/tidynotebook/tidynotebook/pull/1536))
- On a tablet or a phone with a keyboard, the words that you type while a dialog opens go into its first text field, but never into a password. ([PR 1536](https://github.com/tidynotebook/tidynotebook/pull/1536))
- With large text on a phone, the name of a note has the full line, the pages of **Settings** and the email address of a member show all of their text, and the icon of a search field does not cover its text. ([PR 1536](https://github.com/tidynotebook/tidynotebook/pull/1536))
- On a phone, the buttons of a message with two or more lines of buttons stay at the right, in the full app. ([PR 1533](https://github.com/tidynotebook/tidynotebook/pull/1533), [PR 1536](https://github.com/tidynotebook/tidynotebook/pull/1536))
- The edge of a dialog no longer cuts the focus ring of a field or a button. ([PR 1534](https://github.com/tidynotebook/tidynotebook/pull/1534))
- In **Settings**, each message, hint and loading state has the same space around it as the rows next to it. A list that did not load shows **Try again** in its message. On a phone, a long value no longer breaks the name of a limit. ([PR 1533](https://github.com/tidynotebook/tidynotebook/pull/1533))
- When you leave a note page in Safari and come back, the words that you type next are saved again. Before, they could stay in the page only and be lost when the browser ended it. ([PR 1510](https://github.com/tidynotebook/tidynotebook/pull/1510))
- A note that another device restored from Trash no longer stays in Trash on this device. A device that has such a note corrects it at the next start with a connection. ([PR 1512](https://github.com/tidynotebook/tidynotebook/pull/1512))
- When you reload at the moment you save a task, the change is kept, or a message says that it was not saved. In Trash, an old message goes away when a later restore works. ([PR 1500](https://github.com/tidynotebook/tidynotebook/pull/1500))
- The export of a workspace no longer stops when the server cannot find a picture. The zip file names the missing pictures. ([PR 1502](https://github.com/tidynotebook/tidynotebook/pull/1502))
- A note opens faster while other notes of the workspace change, and it no longer says for a moment that editing is unavailable. ([PR 1504](https://github.com/tidynotebook/tidynotebook/pull/1504))
- A note that you put in Trash in one tab does not come back when another tab moves it at the same time. ([PR 1501](https://github.com/tidynotebook/tidynotebook/pull/1501))
- In Safari, the notice about offline data also says that the browser can remove it if you do not use the app for 7 days. ([PR 1506](https://github.com/tidynotebook/tidynotebook/pull/1506))
- When the server answers a sign-out, the browser also clears its HTTP cache of the site. The files of the app stay, so the app still opens offline. ([PR 1508](https://github.com/tidynotebook/tidynotebook/pull/1508))
- A new name of a note is kept when you reload or close the page before you press Enter. ([PR 1507](https://github.com/tidynotebook/tidynotebook/pull/1507))
- A second fast change of a task is no longer refused when the page reloaded after the first one. ([PR 1509](https://github.com/tidynotebook/tidynotebook/pull/1509))
- Words that you type just before the page closes or reloads are no longer lost in Safari. ([PR 1487](https://github.com/tidynotebook/tidynotebook/pull/1487))
- Words that a full browser could not store in a note stay when a second tab or another device changes the same note, and removed text does not come back. ([PR 1485](https://github.com/tidynotebook/tidynotebook/pull/1485))
- An export of a note or a workspace and a new published link have the last words that you typed. When the server does not have them, a message says why, and there is no old file and no link. ([PR 1492](https://github.com/tidynotebook/tidynotebook/pull/1492))
- Firefox opens the app from your device while the server cannot be reached. Offline, it no longer shows an old list in Trash and no longer exports an old version of a note. ([PR 1494](https://github.com/tidynotebook/tidynotebook/pull/1494), [PR 1496](https://github.com/tidynotebook/tidynotebook/pull/1496))
- With no connection and many notes, the app no longer stops for a moment when you open a note. ([PR 1486](https://github.com/tidynotebook/tidynotebook/pull/1486))
- With **Show tasks from all workspaces** on, a task of another workspace opens in the same page, and the add line keeps the workspace that you chose. When you lose access to that workspace, the form keeps your words and asks for another one. ([PR 1476](https://github.com/tidynotebook/tidynotebook/pull/1476))
- When two AI apps change the same table row or section of a note at the same moment, the note keeps one text, and the other app is told to read the note again. ([PR 1482](https://github.com/tidynotebook/tidynotebook/pull/1482))
- On a phone, **Rename** in the menu of a note puts the cursor in the name. The details of a task or a note and the name of a task stay above the keyboard, and **Publish** is the main button when you publish. ([PR 1489](https://github.com/tidynotebook/tidynotebook/pull/1489))
- An export on an iPhone keeps its file until you agree to the download. ([PR 1489](https://github.com/tidynotebook/tidynotebook/pull/1489))
- When a browser does not remove all of your data at the sign-out, the message about it stays on the sign-in page until you close it or try again. You also see it after you delete your account. ([PR 1480](https://github.com/tidynotebook/tidynotebook/pull/1480))
- On a phone, you now see why a reminder cannot be added. ([PR 1480](https://github.com/tidynotebook/tidynotebook/pull/1480))
- The open task list keeps its mark in the sidebar while a task is open. The keyboard focus stays in place while a choice in Settings is saved and after a failed **Restore** in Trash. ([PR 1483](https://github.com/tidynotebook/tidynotebook/pull/1483))
- The link of an invitation that you used already tells you to sign in. When the terms or the privacy notice change while you create an account, the form shows the new version and keeps your text. ([PR 1488](https://github.com/tidynotebook/tidynotebook/pull/1488))
- The page and the email for a new password say when API keys and connected apps stop, and the sign-in page confirms that your account is deleted. ([PR 1488](https://github.com/tidynotebook/tidynotebook/pull/1488))
- Small corrections of the links in account emails. ([PR 1484](https://github.com/tidynotebook/tidynotebook/pull/1484))
- Administration: **Users** asks before it changes a role or disables an account, and marks a locked account. The results of actions are always in view, the forms show which field has a wrong value, and **Legal documents** asks before it drops text that you typed. ([PR 1490](https://github.com/tidynotebook/tidynotebook/pull/1490), [PR 1491](https://github.com/tidynotebook/tidynotebook/pull/1491))
- A new name of a note stays when the page reloads directly after you type it. ([PR 1498](https://github.com/tidynotebook/tidynotebook/pull/1498))
- The back gesture in Settings goes one level up and no longer closes all of Settings. ([PR 1497](https://github.com/tidynotebook/tidynotebook/pull/1497))
- Notes and tasks go to the server again by themselves when the connection ends in the middle of an answer. The app opens the notes of the device when a network, for example in a hotel, answers in place of the server. ([PR 1475](https://github.com/tidynotebook/tidynotebook/pull/1475))
- When a device could not store the last words of a note and the note goes to Trash, the words are in **Needs attention**. ([PR 1469](https://github.com/tidynotebook/tidynotebook/pull/1469))
- When text that a device could not store in a note would replace text from another device, the app asks which text to keep. A note opens with the text that a second tab could not store, also after the note gets a new name. ([PR 1458](https://github.com/tidynotebook/tidynotebook/pull/1458), [PR 1470](https://github.com/tidynotebook/tidynotebook/pull/1470))
- A note that comes back from Trash keeps its newest name, also when a device had work that it did not send. ([PR 1461](https://github.com/tidynotebook/tidynotebook/pull/1461))
- After a server is restored from a backup, tasks of a workspace that is not open go to the server again without a visit to that workspace. ([PR 1468](https://github.com/tidynotebook/tidynotebook/pull/1468))
- The last words of a note go to the server after you open a mail link or when an update cannot start. ([PR 1460](https://github.com/tidynotebook/tidynotebook/pull/1460))
- **Remove and sign out** is complete also while the app is busy. If your browser does not remove everything, the app tells you, and you can try again. ([PR 1464](https://github.com/tidynotebook/tidynotebook/pull/1464), [PR 1467](https://github.com/tidynotebook/tidynotebook/pull/1467))
- An AI app that adds text at the start of a note keeps the properties of the note. It can no longer break a table, or repeat a heading, when it changes one row or one section. ([PR 1471](https://github.com/tidynotebook/tidynotebook/pull/1471))
- Lines in Arabic, Hebrew and other scripts that run from right to left start at the right, and **Home**, **End** and the arrow keys follow them. On a touch screen, a tap on the right margin of such a list item puts the cursor in the item or checks its box. ([PR 1451](https://github.com/tidynotebook/tidynotebook/pull/1451), [PR 1454](https://github.com/tidynotebook/tidynotebook/pull/1454))
- A task form that stays open over midnight shows and saves the correct day for words such as "tomorrow", and the quick dates follow the day. The app sees within one minute that your device moved to another time zone. ([PR 1466](https://github.com/tidynotebook/tidynotebook/pull/1466))
- **Add reminder** does not add a reminder whose time is over, or one that the task has already. The time can be words such as "5pm", and the reminders are in the order of their time. ([PR 1455](https://github.com/tidynotebook/tidynotebook/pull/1455), [PR 1466](https://github.com/tidynotebook/tidynotebook/pull/1466))
- A date of another year shows its year, and a task such as "every day at 8am" starts tomorrow when the time is over today. ([PR 1457](https://github.com/tidynotebook/tidynotebook/pull/1457))
- The message after an edit moves a task to a different list has the name of the task and **Undo**. A change of many tasks shows a message while it runs. ([PR 1457](https://github.com/tidynotebook/tidynotebook/pull/1457))
- **Completed** shows how many steps of a repeating task were done, and a link to a task in Trash says that the task is in Trash. ([PR 1457](https://github.com/tidynotebook/tidynotebook/pull/1457))
- Offline, a task of another workspace shows in its new list at once after you change its date. ([PR 1477](https://github.com/tidynotebook/tidynotebook/pull/1477))
- The keyboard focus stays in place after you edit, restore or remove an item in the task lists, in Trash and in **Needs attention**, and while a switch in Settings is saved. **Open today's note** in the calendar puts the caret in the note. ([PR 1455](https://github.com/tidynotebook/tidynotebook/pull/1455), [PR 1457](https://github.com/tidynotebook/tidynotebook/pull/1457), [PR 1477](https://github.com/tidynotebook/tidynotebook/pull/1477))
- An import tells you when the connection is lost and shows the size of the files that it sends. The browser asks before you close the page while an import runs. ([PR 1472](https://github.com/tidynotebook/tidynotebook/pull/1472))
- One image that is too large or damaged no longer stops a shared item. The page names it and saves the others. ([PR 1473](https://github.com/tidynotebook/tidynotebook/pull/1473))
- The share page keeps the last typed words when you go to another place directly after you type. ([PR 1463](https://github.com/tidynotebook/tidynotebook/pull/1463))
- With a large text size of the browser, the header, the navigation, the menus and the sort choices of the search stay readable on the screen of a phone. ([PR 1462](https://github.com/tidynotebook/tidynotebook/pull/1462), [PR 1465](https://github.com/tidynotebook/tidynotebook/pull/1465))
- On a phone, the account button stays on the screen when a note is not saved. A red mark shows the problem and opens its details. ([PR 1474](https://github.com/tidynotebook/tidynotebook/pull/1474))
- An update no longer stops the app when a network answers in place of a file of the new version. ([PR 1478](https://github.com/tidynotebook/tidynotebook/pull/1478))
- **Add task** and **Edit** keep the words that you did not save when you open another list, reload the page or close the tab. A changed step is saved when you leave its field. ([PR 1444](https://github.com/tidynotebook/tidynotebook/pull/1444))
- The words that you typed in a task go to a note when the task was deleted or completed, or when you lost the access to its workspace, before you saved. Recovered text goes to a workspace that only you can see. ([PR 1444](https://github.com/tidynotebook/tidynotebook/pull/1444))
- The task editor shows the limit of a name and a description, and keeps the words that are too long. **Needs attention** has **Copy text**. ([PR 1444](https://github.com/tidynotebook/tidynotebook/pull/1444))
- After you restore a note, live editing with other people starts again by itself, and **Links to this note** shows the links at once. ([PR 1441](https://github.com/tidynotebook/tidynotebook/pull/1441), [PR 1447](https://github.com/tidynotebook/tidynotebook/pull/1447))
- The message that a note is in Trash goes away when you restore the note in another place, **Empty Trash** names only what it deletes, and the keyboard focus stays in the list after you delete something permanently. ([PR 1442](https://github.com/tidynotebook/tidynotebook/pull/1442))
- When you make a full list bold and then type, no stars stay after the new text. ([PR 1446](https://github.com/tidynotebook/tidynotebook/pull/1446))
- The switch that lets AI apps only read a folder shows the new state at once, and shows that it saves. ([PR 1446](https://github.com/tidynotebook/tidynotebook/pull/1446))
- The search finds the export of a note again with **Export this note as Markdown** and **Export this note as HTML**. ([PR 1446](https://github.com/tidynotebook/tidynotebook/pull/1446))
- **Restore** brings a note back for everyone, also when the note is open in two tabs. A note in Trash does not stay in the list after an update. ([PR 1450](https://github.com/tidynotebook/tidynotebook/pull/1450))
- Text that a device could not store in a note stays on the device after an update. ([PR 1452](https://github.com/tidynotebook/tidynotebook/pull/1452))
- Your first letters go where you expect them: into a new note or the note of today, a note that you open from the search, the first field of a dialog, and a new task. ([PR 1398](https://github.com/tidynotebook/tidynotebook/pull/1398), [PR 1399](https://github.com/tidynotebook/tidynotebook/pull/1399), [PR 1400](https://github.com/tidynotebook/tidynotebook/pull/1400), [PR 1411](https://github.com/tidynotebook/tidynotebook/pull/1411))
- The app loses no typed words when it updates, and **Update now** waits for the first words of a note or a task that the app could not save yet. ([PR 1421](https://github.com/tidynotebook/tidynotebook/pull/1421), [PR 1439](https://github.com/tidynotebook/tidynotebook/pull/1439))
- **Delete** and **F2** in the sidebar act only on a row that you see marked. Before, **Delete** could move another note to Trash. ([PR 1400](https://github.com/tidynotebook/tidynotebook/pull/1400))
- A task that you end with Enter is saved also when you press Escape or open another list at once. ([PR 1399](https://github.com/tidynotebook/tidynotebook/pull/1399))
- A change of a task that waits on the device no longer replaces a newer value that you did not see. It waits in **Needs attention**. ([PR 1395](https://github.com/tidynotebook/tidynotebook/pull/1395))
- **Undo** and the list **Completed** use the newest completion of a task, also when the database of an installation is not in UTC. ([PR 1424](https://github.com/tidynotebook/tidynotebook/pull/1424))
- When two devices make the note of the same day before they sync, the second note gets a free name and goes to the server. A message shows you where your words are. ([PR 1404](https://github.com/tidynotebook/tidynotebook/pull/1404))
- A new note takes the name of its heading also when you close or reload the page directly after you type, and words in a second tab of a note go up also when you close that tab at once. ([PR 1432](https://github.com/tidynotebook/tidynotebook/pull/1432), [PR 1436](https://github.com/tidynotebook/tidynotebook/pull/1436))
- After a bad connection, words that wait on a device go out without a reload of the app. After a short loss of the connection, you see the cursors of other people again at once. ([PR 1422](https://github.com/tidynotebook/tidynotebook/pull/1422), [PR 1430](https://github.com/tidynotebook/tidynotebook/pull/1430))
- The sync waits after a refused save. A save past the limit of the server stays on the device with its full text, in **Needs attention**. ([PR 1378](https://github.com/tidynotebook/tidynotebook/pull/1378), [PR 1401](https://github.com/tidynotebook/tidynotebook/pull/1401))
- An image goes into its note also when you open another note before the upload ends. A failed image keeps a message with the name of the file, and **Try again** sends only the failed images. ([PR 1406](https://github.com/tidynotebook/tidynotebook/pull/1406))
- **Bold** and the other text styles on more than one list item, heading, quote or paragraph go around the text of each one, and the lists and headings stay. ([PR 1438](https://github.com/tidynotebook/tidynotebook/pull/1438))
- Text that you type over a selected table or a part of a list keeps its first letter and its order, and leaves no `|` and no empty line. ([PR 1440](https://github.com/tidynotebook/tidynotebook/pull/1440))
- On a phone, Back closes an open search, menu, dialog or panel first, and the note stays open. The menu of a table column, the messages and the name of a note have more room. ([PR 1402](https://github.com/tidynotebook/tidynotebook/pull/1402), [PR 1413](https://github.com/tidynotebook/tidynotebook/pull/1413), [PR 1436](https://github.com/tidynotebook/tidynotebook/pull/1436), [PR 1439](https://github.com/tidynotebook/tidynotebook/pull/1439))
- A note that you move from a read-only folder to a new folder stays read-only for AI apps. A message tells you when AI apps can change a note that you moved out of a read-only folder. ([PR 1407](https://github.com/tidynotebook/tidynotebook/pull/1407))
- When an AI app uses one request ID for two different changes of a note, the second change is refused with a clear message. Before, the app got the answer that the change was already saved. ([PR 1396](https://github.com/tidynotebook/tidynotebook/pull/1396))
- The page that connects an AI app says what the app can do with the access that you select. ([PR 1426](https://github.com/tidynotebook/tidynotebook/pull/1426))
- Sign out closes the account in each tab, stops an import or other long work, and also works without a connection. **Remove and sign out** removes everything that the app keeps of your account on the device. ([PR 1410](https://github.com/tidynotebook/tidynotebook/pull/1410), [PR 1414](https://github.com/tidynotebook/tidynotebook/pull/1414), [PR 1434](https://github.com/tidynotebook/tidynotebook/pull/1434))
- A link to a workspace that you cannot open says so, and a wrong address says that the note was not found. The page of an invitation that you accepted before tells you where its workspace is. ([PR 1403](https://github.com/tidynotebook/tidynotebook/pull/1403), [PR 1419](https://github.com/tidynotebook/tidynotebook/pull/1419))
- On a published page, Back, Reload and **Back to shared page** work after the password. The list of a published folder shows subfolders and has the order of the sidebar, and notes in Arabic and Hebrew go from right to left. ([PR 1412](https://github.com/tidynotebook/tidynotebook/pull/1412))
- An import names the files that cannot come in, and keeps the width of Obsidian pictures and underlined text from Evernote and Word. The ZIP file of an export has the name of the workspace. ([PR 1417](https://github.com/tidynotebook/tidynotebook/pull/1417))
- The share page keeps your changes after a reload and says which image it saves. A file that a note cannot hold no longer makes an empty note. ([PR 1413](https://github.com/tidynotebook/tidynotebook/pull/1413))
- Members, Devices, Trash, Publish and other pages say when a list did not load or what you can do with no connection. The settings **Images** and **Older versions** under **Offline** had no effect and are gone. ([PR 1428](https://github.com/tidynotebook/tidynotebook/pull/1428), [PR 1429](https://github.com/tidynotebook/tidynotebook/pull/1429))
- A search for `c++` or `c#` marks the note and not a new task, and the page **Tags** does not say "No tags yet" while notes still load. ([PR 1425](https://github.com/tidynotebook/tidynotebook/pull/1425))
- **New note** in the search no longer uses the folder of the last note after you go to **All notes**. Screen readers read the result of a sign-up and of a password reset, and marked words show with the contrast colors of the system. ([PR 1431](https://github.com/tidynotebook/tidynotebook/pull/1431))
- A note in Trash stays there until somebody restores it. After a restore it keeps its text and its newest name, and you can write in the open note again with no reload. Text that a device did not send waits on that device, and you can read and copy it. ([PR 1415](https://github.com/tidynotebook/tidynotebook/pull/1415))
- AI apps get a clear reason when a task or a note path is not valid, so they can correct it. ([PR 1420](https://github.com/tidynotebook/tidynotebook/pull/1420))
- **Apply again** for a to-do change keeps the words of other people when an older open editor was saved in the meantime. The text of that editor goes to **Needs attention**. ([PR 1384](https://github.com/tidynotebook/tidynotebook/pull/1384))
- Words in the open editor of a to-do no longer go away when your role changes to Viewer or you lose access to the workspace. They go to a note in your own workspace. ([PR 1372](https://github.com/tidynotebook/tidynotebook/pull/1372))
- When you open search or the list of shortcuts and type at once, the first letters now go to the search and not into your note. ([PR 1380](https://github.com/tidynotebook/tidynotebook/pull/1380))
- Renaming, moving or deleting a folder with many notes is about 5 times faster, no longer blocks the app and no longer uses gigabytes of memory. ([PR 1370](https://github.com/tidynotebook/tidynotebook/pull/1370), [PR 1375](https://github.com/tidynotebook/tidynotebook/pull/1375))
- A closed section no longer opens by itself on a slow device when another person writes in it. ([PR 1367](https://github.com/tidynotebook/tidynotebook/pull/1367))
- A press on the reminders, the repeat or the source in a to-do of the list moves the focus to the field of that to-do, also when the details showed another one. ([PR 1306](https://github.com/tidynotebook/tidynotebook/pull/1306))
- Keep the change of another person when you change the same field of a to-do two times in a short time. Your changes go to **Needs attention**. ([PR 1343](https://github.com/tidynotebook/tidynotebook/pull/1343))
- **Apply again** in **Needs attention** keeps the words that another person wrote in the description of a to-do. ([PR 1352](https://github.com/tidynotebook/tidynotebook/pull/1352))
- Text that you type over more than one selected table cell no longer damages the table, also with an input method, for example for Japanese or Chinese. ([PR 1362](https://github.com/tidynotebook/tidynotebook/pull/1362), [PR 1365](https://github.com/tidynotebook/tidynotebook/pull/1365))
- Words that you type on the line under a table no longer become table rows when the line starts with a space. ([PR 1363](https://github.com/tidynotebook/tidynotebook/pull/1363))
- In Firefox, text that you type over selected lines no longer joins the next line. ([PR 1361](https://github.com/tidynotebook/tidynotebook/pull/1361))
- A move of many to-dos shows in the list much sooner, and its **Undo** stays available. A second quick move of a to-do that repeats is not lost. ([PR 1318](https://github.com/tidynotebook/tidynotebook/pull/1318))
- One undo takes back a full word that you wrote with an input method, for example in Japanese, Chinese or Korean. ([PR 1344](https://github.com/tidynotebook/tidynotebook/pull/1344))
- The word count of a note is right in a language without spaces between words, for example Chinese, Japanese or Thai. ([PR 1319](https://github.com/tidynotebook/tidynotebook/pull/1319))
- An imported web page or Word document keeps each letter of a word beside bold signs, so a search finds it. Names with underscores have no backslashes. ([PR 1345](https://github.com/tidynotebook/tidynotebook/pull/1345))
- When you lose access to a workspace that is open, its notes leave the screen a few seconds after you come back to the window. ([PR 1324](https://github.com/tidynotebook/tidynotebook/pull/1324))
- On the first visit in Safari, each part of the app opens offline when the app is stored on the device. Before, this needed a second visit. The first visit no longer shows a message about a new version. ([PR 1333](https://github.com/tidynotebook/tidynotebook/pull/1333))
- A note that you only open, while a change of it waits to sync, no longer gets an empty version in its history. ([PR 1321](https://github.com/tidynotebook/tidynotebook/pull/1321))
- After an update, the tags of a workspace are complete sooner while the server also updates the search data of other workspaces. One damaged note no longer stops the update of the search data of the other notes. ([PR 1322](https://github.com/tidynotebook/tidynotebook/pull/1322))
- When the browser cannot open its storage, a folder action says so. It does not ask you to try again. ([PR 1317](https://github.com/tidynotebook/tidynotebook/pull/1317))
- Words that you type offline next to a word, or between other words of a sentence, now stay at their place when an AI app, a restore or another device replaces a word there. Before, they could go to the wrong side of the new word or to the end of the new text. Words that you type inside the replaced word still go after the new word. ([PR 1302](https://github.com/tidynotebook/tidynotebook/pull/1302), [PR 1316](https://github.com/tidynotebook/tidynotebook/pull/1316))
- Words that you type while many changes of to-dos wait for the sync now go to the server between these changes. Before, they waited for the last one. ([PR 1304](https://github.com/tidynotebook/tidynotebook/pull/1304))
- A new note now finds a free name also on a device that is many changes behind. Before, it could go to **Needs attention**. A number that you typed in a name now stays: a second **Chapter 12** gets the name **Chapter 12 2** and not **Chapter 13**. ([PR 1301](https://github.com/tidynotebook/tidynotebook/pull/1301))
- **Needs attention** now shows beside the buttons of a note why **Retry**, **Save as new note** or **Discard** did not work. Before, this message was only at the top of the page. ([PR 1301](https://github.com/tidynotebook/tidynotebook/pull/1301))
- A table stays a table when two people add rows or columns to it at the same time, or when one person aligns a column while another person adds, deletes or moves a row or adds a column. This is true for a table whose lines start and end with `|`, also with no spaces in its cells. ([PR 1296](https://github.com/tidynotebook/tidynotebook/pull/1296), [PR 1309](https://github.com/tidynotebook/tidynotebook/pull/1309), [PR 1327](https://github.com/tidynotebook/tidynotebook/pull/1327))
- A note that starts with `---` and has no closing `---` now shows its headings, lists and tables. Before, the full note was one grey block. ([PR 1299](https://github.com/tidynotebook/tidynotebook/pull/1299))
- While you select more than one to-do, a press on a check box now selects the to-do. Before, it completed the to-do. ([PR 1303](https://github.com/tidynotebook/tidynotebook/pull/1303))
- On a phone, the menu of a table column now shows **Sort A to Z** and **Sort Z to A** without a scroll, the `/` menu no longer shows keys of a computer keyboard, and the message with **Undo** no longer covers the choices of an open sheet. ([PR 1305](https://github.com/tidynotebook/tidynotebook/pull/1305), [PR 1311](https://github.com/tidynotebook/tidynotebook/pull/1311))
- A note with a long name now also shows its folder in **All notes**, in the notes of a tag and on the search page. ([PR 1313](https://github.com/tidynotebook/tidynotebook/pull/1313))
- The notice that the browser can remove offline data no longer moves the text while you write in a note. It shows on the next page. ([PR 1311](https://github.com/tidynotebook/tidynotebook/pull/1311))
- One change that the server cannot process no longer stops the sync of all other changes. After several tries it goes to **Needs attention** with its text. ([PR 1251](https://github.com/tidynotebook/tidynotebook/pull/1251))
- A new note no longer stops with an error when another device used its name first. It gets a number, for example **New note 2**. Words that you type just before you move or rename a note now always sync. ([PR 1287](https://github.com/tidynotebook/tidynotebook/pull/1287))
- Typing stays smooth in a workspace with thousands of notes. ([PR 1250](https://github.com/tidynotebook/tidynotebook/pull/1250))
- When you open the app without a connection, **Today** and the other to-do lists use your time zone and not UTC, and **All workspaces** stays on. ([PR 1269](https://github.com/tidynotebook/tidynotebook/pull/1269))
- In a table, <kbd>Home</kbd> and <kbd>End</kbd> keep the cursor in its row, so the text that you type next stays in the cell. An open menu of a row or a column acts on the correct cell when another person changes the note at the same time. ([PR 1294](https://github.com/tidynotebook/tidynotebook/pull/1294), [PR 1295](https://github.com/tidynotebook/tidynotebook/pull/1295))
- When you restore a version from before a move, the links in the note now go to the correct notes. When a note comes back from Trash at another path, the links of other notes follow it. **Version history** shows the number of changed lines also when the device or the connection is slow. ([PR 1262](https://github.com/tidynotebook/tidynotebook/pull/1262))
- When you sign in to another account in a second tab, a change of your settings no longer goes to that account. ([PR 1292](https://github.com/tidynotebook/tidynotebook/pull/1292))
- In a long sidebar, <kbd>End</kbd> and <kbd>Home</kbd> now show the row that they select. ([PR 1270](https://github.com/tidynotebook/tidynotebook/pull/1270))
- Voice control now finds **Undo** after you move a to-do to Trash. ([PR 1271](https://github.com/tidynotebook/tidynotebook/pull/1271))
- The MCP server now tells an AI app which field of a refused call is wrong and which value it takes. When a heading, a table row or a text does not match, the answer shows the headings, the first cells or the closest lines of the note. It also accepts a heading without its `#` marks when only one heading has that name, a folder with a slash at its end, and a note path without `.md`. Before, an AI app had to guess or to read the note again. ([PR 1215](https://github.com/tidynotebook/tidynotebook/pull/1215))
- Markdown that you type by hand now stays as you type it. A table with `|` marks stays text until you leave it, and then shows as a table. Before, the cursor jumped into the first row in the middle of the second line. A list mark, a quote mark or a closing code fence that you type after the app wrote the same mark no longer doubles it. A closing brace in a code block goes back to its indentation. ([PR 1217](https://github.com/tidynotebook/tidynotebook/pull/1217))
- **Enter** in an empty last row now leaves a table, as it ends a list. Before, it added a row each time. ([PR 1217](https://github.com/tidynotebook/tidynotebook/pull/1217))
- After a permanent deletion of a note, no text of the note stays in the storage of your browser, also not of its older versions. The app also removes what earlier versions of the app left, at its next starts with a connection. Words that were not sent go to **Needs attention**. Before, the text stayed until you signed out. This needs a current browser. ([PR 1219](https://github.com/tidynotebook/tidynotebook/pull/1219))
- A person whose account is locked can no longer read or export the notes of a team. The export of the workspaces that the person owns still works. See [Your account](docs/guide/account.md#if-your-account-is-locked). ([PR 1220](https://github.com/tidynotebook/tidynotebook/pull/1220))
- When a device lacks words of a note after an earlier error of the server, it now finds this at the next change of the note and gets the full text. Before, the words were missing on that device until you opened the note online. ([PR 1221](https://github.com/tidynotebook/tidynotebook/pull/1221))
- A person whose account support locked now reads that support can unlock it, with a link to the help page. Before, the page told the person to open billing, and a payment did not unlock the account. ([PR 1225](https://github.com/tidynotebook/tidynotebook/pull/1225))
- A locked account gets no team reminders. ([PR 1227](https://github.com/tidynotebook/tidynotebook/pull/1227))
- After the unlock of an account, an open app shows changes of other people at once again, and an open note can be written again without a reload. ([PR 1227](https://github.com/tidynotebook/tidynotebook/pull/1227))
- The link in the last sign-up message still works when you ask for more messages than one address can get in an hour. ([PR 1232](https://github.com/tidynotebook/tidynotebook/pull/1232))
- A change of the text settings that you make with no connection now goes to your account later, also after you close the app. A change that waits does not go to the account of another person who signs in on the same browser. ([PR 1240](https://github.com/tidynotebook/tidynotebook/pull/1240))
- A task whose text ends with half of an emoji no longer stops the sync of a device. ([PR 1244](https://github.com/tidynotebook/tidynotebook/pull/1244))
- **All notes** now shows the correct time of each note when you have no connection. ([PR 1236](https://github.com/tidynotebook/tidynotebook/pull/1236))
- With a contrast theme of the operating system, quotes now have their bar, main buttons have an edge, and the theme cards in **Settings** show their colours. ([PR 1245](https://github.com/tidynotebook/tidynotebook/pull/1245))
- The <kbd>Tab</kbd> key no longer stops on an invisible field in **Settings**. ([PR 1245](https://github.com/tidynotebook/tidynotebook/pull/1245))
- A save through the API no longer fails when the name of the version holds half of an emoji. Text with a NUL character now gets a clear answer. ([PR 1246](https://github.com/tidynotebook/tidynotebook/pull/1246))
- An open team note now becomes editable again after an unlock, also when the server lost its database connection at that moment. ([PR 1248](https://github.com/tidynotebook/tidynotebook/pull/1248))
- A password reset message now arrives also after several sign-up attempts with the same address. ([PR 1249](https://github.com/tidynotebook/tidynotebook/pull/1249))
- A sign-out now asks before it removes words that version 0.38.40 or an older version left only on the device. Before, it removed them without a question. ([PR 1257](https://github.com/tidynotebook/tidynotebook/pull/1257))
- An import of a ZIP file now stops before it saves a note when one note is not plain UTF-8 text, and it tells you the name of that note. Before, it saved the notes before that one and then stopped. ([PR 1265](https://github.com/tidynotebook/tidynotebook/pull/1265))
- Notes open faster while many changes are saved. ([PR 1258](https://github.com/tidynotebook/tidynotebook/pull/1258))
- The database migration now stops with a clear message when an object made by hand has the name of one of three indexes but not its definition. ([PR 1233](https://github.com/tidynotebook/tidynotebook/pull/1233))
- A task list request of the API or the MCP server with the sort `added-asc` or `added-desc` now gives the tasks by the date they were added. Before, each such request failed. ([PR 1101](https://github.com/tidynotebook/tidynotebook/pull/1101))
- A published note now shows emphasis such as `**a*_` in the same way as the editor. Before, the page showed the marks as text. ([PR 1130](https://github.com/tidynotebook/tidynotebook/pull/1130))
- A footnote of a published note now links back to each reference, also to a reference inside another footnote. ([PR 1130](https://github.com/tidynotebook/tidynotebook/pull/1130))
- A link of a published note with a web address in its label, such as `[<https://a.example>](https://b.example)`, now opens its target, as in the editor. Before, it opened the address in the label. ([PR 1155](https://github.com/tidynotebook/tidynotebook/pull/1155))
- The editor now shows a web address that is the label of a link, such as `[https://example.com](https://example.com/page)`. Before, the link showed no text. A click on such a link always opens its target, a heading keeps its addresses in the outline, and an image with an address in its label loads its own picture. ([PR 1134](https://github.com/tidynotebook/tidynotebook/pull/1134))
- A table column in the editor now has the width of the text that it shows. Before, a bold word, a code span or an open link could break over two or more lines although the table had space. ([PR 1154](https://github.com/tidynotebook/tidynotebook/pull/1154))
- The editor now colours the whole code block when a long or slow edit is stopped inside it, in a note with front matter. Before, the rest of the block could stay without colours. ([PR 1145](https://github.com/tidynotebook/tidynotebook/pull/1145))
- The first sync and a later sync start a read again after 5 seconds when the connection gives no answer. Before, one such read could hold the sync for 15 seconds or more. ([PR 1148](https://github.com/tidynotebook/tidynotebook/pull/1148))
- A change from another device now arrives in about 5 seconds while the live connection comes back. Before, it could take 15 seconds or more. ([PR 1149](https://github.com/tidynotebook/tidynotebook/pull/1149))
- A tab that you open while the server is down now goes back to live editing in 15 seconds or less after the server returns. Before, it could show **Reconnecting** for up to 5 minutes. ([PR 1153](https://github.com/tidynotebook/tidynotebook/pull/1153))
- An AI app now completes and reopens tasks over MCP with fewer refused calls. Before, some apps sent the revision of a task as text, and the server refused each such call. ([PR 1152](https://github.com/tidynotebook/tidynotebook/pull/1152))
- The MCP tools now say which priority is the highest, how to give a reminder before the deadline, how to name a heading, and that an insert into a note adds no line break. Before, an AI app could set the wrong priority or damage a table. ([PR 1152](https://github.com/tidynotebook/tidynotebook/pull/1152))
- OpenAI plugin package 0.2.7 now covers tasks and recent changes in its listing and its skill, and it names its developer. Before, it described notes only. One command builds and checks the ZIP for the OpenAI portal, with one plugin folder in the Codex format. ([PR 1165](https://github.com/tidynotebook/tidynotebook/pull/1165))
- The hourly cleanup jobs now run one minute after the server starts, and then each hour. Before, the first run came one hour after the start, so an installation that restarted the server more often than that ran no hourly job at all. ([PR 1163](https://github.com/tidynotebook/tidynotebook/pull/1163))
- An installation that limits new accounts no longer stops email sign-ups after 60 messages in 24 hours. When the mail service refuses a message, the sign-up page now says so and puts **Continue with Google** first. The same address can then use Google at once. Before, the page could say that a message was on its way when it was not, and Google then refused the address for up to a day. ([PR 1166](https://github.com/tidynotebook/tidynotebook/pull/1166))
- An invitation that the mail service refuses no longer stays in the list without a link that works. The administrator sees the reason and can invite the person again. ([PR 1166](https://github.com/tidynotebook/tidynotebook/pull/1166))
- The MCP tool `complete_task` now says how it works: it finds the task by its occurrence or its completion, accepts an older revision, and answers `unchanged` when it completed nothing. Before, its description said that it reports a stale revision, which it never did. The API guide has the same correction. ([PR 1170](https://github.com/tidynotebook/tidynotebook/pull/1170))
- A large change of a note by an AI app, a restore, an import or a move now has a limited cost. A full change of a typical note of 1 MB takes about 2 seconds. The saved text is always exact. When almost all of a very large note changes, an edit made at the same time on another device can move to the edge of the changed part. ([PR 1171](https://github.com/tidynotebook/tidynotebook/pull/1171))
- An AI app that you connected, such as Claude or ChatGPT, now stays connected until you remove it, or until nobody uses it for one year. Before, a lost answer, two copies of one app, a month without use or many people behind one address could end the connection. An app that is connected now can need one more sign-in. See [Connect an AI agent](docs/guide/mcp.md#disconnect-an-agent). ([PR 1168](https://github.com/tidynotebook/tidynotebook/pull/1168))
- Two people with one shared address, such as an office, can now allow an AI app at the same moment. An AI app can also end two connections at the same moment. Before, the second request could fail with a server error, and a second try worked. ([PR 1180](https://github.com/tidynotebook/tidynotebook/pull/1180))
- An import of a workspace with many links between its notes now works. Before, an import with more than about 13,000 links in one group of up to 1,000 notes failed, and a retry failed too. ([PR 1174](https://github.com/tidynotebook/tidynotebook/pull/1174))
- An open app now asks at once when new terms or a new privacy policy apply, and it keeps the text that you typed. After you accept them, each open tab goes back to the same place and sends the text. If your device could not save the text, the page tells you before you close it or sign out. Before, the app stopped its saves and showed a note as **View only** until you loaded the page again. ([PR 1176](https://github.com/tidynotebook/tidynotebook/pull/1176))
- The server now reads a large note for the search and the backlinks in a worker thread. The results are the same as before. ([PR 1177](https://github.com/tidynotebook/tidynotebook/pull/1177))
- A person who connects an AI app and is not signed in can now use **Continue with Google** on that page, and then chooses the access of the app. Before, a person with only a Google login could not continue there. A new person accepts the terms and then comes back to the same request, also after a sign-in with a password. Before, the request was lost at that step. See [Sign in with Google](docs/guide/google-sign-in.md). ([PR 1181](https://github.com/tidynotebook/tidynotebook/pull/1181))
- A person with a locked account who connects an AI app again now sees that the account is locked. Before, an error page showed. ([PR 1181](https://github.com/tidynotebook/tidynotebook/pull/1181))
- Notes now open at once after a large import. ([PR 1193](https://github.com/tidynotebook/tidynotebook/pull/1193))
- The first save of a large note after a pause no longer waits for the start of that worker thread. ([PR 1179](https://github.com/tidynotebook/tidynotebook/pull/1179))
- Notes, their history and sync changes now load without a wait for a save in the same workspace. ([PR 1189](https://github.com/tidynotebook/tidynotebook/pull/1189))
- A new note or a new daily note now takes your text at once while the app still checks for changes at its start. Before, mostly on a slow device, the first words could be lost, and each space could make one more empty note. ([PR 1182](https://github.com/tidynotebook/tidynotebook/pull/1182))
- The first words of a new note now stay when the page ends directly after you type them, for example in a crash of the tab. Before, the next open could show the note without these words and remove them. ([PR 1184](https://github.com/tidynotebook/tidynotebook/pull/1184))
- In rare cases, the last words before a page end could still be lost: in some new notes, and after a retry of a refused save that stopped early. These words now stay. ([PR 1185](https://github.com/tidynotebook/tidynotebook/pull/1185))
- A note that you rename on one device now keeps its new name when another device sends two or more saves that it made before it got the new name, for example offline. Before, the second save brought the old name back. When another note had taken the old name, that save went to **Needs attention**. ([PR 1203](https://github.com/tidynotebook/tidynotebook/pull/1203))
- A tab whose connection closes while it opens a note now goes back to live editing in a few seconds. Before, it could show **Reconnecting** until you loaded the page again. ([PR 1183](https://github.com/tidynotebook/tidynotebook/pull/1183))
- An open note now stays open while the application checks for changes. Before, the note could stop its input for a moment after a reload or a return to the tab, and the keys that you typed then were lost. A note stops its input only when this device did not read the server for more than one day, or on a new device until its first sync ends. It does this from the first moment and for 15 seconds at most, and the cursor then comes back to its place. A time in which the device slept with the application on the screen counts too. ([PR 1196](https://github.com/tidynotebook/tidynotebook/pull/1196))
- A note with unsent words now opens offline after a change from another device and a crash of the tab. A rename from the other device stays when you open it. ([PR 1202](https://github.com/tidynotebook/tidynotebook/pull/1202))
- Gemini CLI can now connect to the MCP server. Before, the server refused each app that receives its sign-in on your computer and does not say that it is such an app. ([PR 1191](https://github.com/tidynotebook/tidynotebook/pull/1191))
- New words in a note that you also moved now reach your other devices together with the move. Before, when you wrote offline in a note with a link and moved it, other devices could miss the new words until they opened the note online. ([PR 1195](https://github.com/tidynotebook/tidynotebook/pull/1195))
- A note that you restore from Trash now has its full text on each device. Before, a device that you set up while the note was in Trash showed it empty, also in **Make a copy**, until you opened it online. ([PR 1195](https://github.com/tidynotebook/tidynotebook/pull/1195))
- When an AI app saves your notes or tasks and the storage has a short error, the server now sends the same save again. Before, the save failed, and the app had to send it again. ([PR 1197](https://github.com/tidynotebook/tidynotebook/pull/1197))
- An app tab now syncs while another tab of the same browser shows a page with no notes, such as the page that connects an AI app or an invitation. Before, the app tab could show **Still syncing** and keep its changes on the device until the other tab closed. ([PR 1194](https://github.com/tidynotebook/tidynotebook/pull/1194))
- A note now opens for live editing without a wait for a save in the same workspace. The list of published links also does not wait. ([PR 1200](https://github.com/tidynotebook/tidynotebook/pull/1200))
- After you sign in with a second account, an app tab now syncs while another tab still shows a page with no notes from the first account. Before, the changes of the second account stayed on the device until the other tab closed. ([PR 1201](https://github.com/tidynotebook/tidynotebook/pull/1201))
- A note that you move or rename in the sidebar directly after you type now stays there. Before, the automatic save of the text could put the note back in its old folder or give it its old name. ([PR 1205](https://github.com/tidynotebook/tidynotebook/pull/1205))
- When the browser refuses one write to its storage, for example because the storage is full, words that you type later now stay in more cases. Before, when you opened the note again, typed on and the page ended at once, the next open could remove these words. Words can still be lost in rare cases, for example when more writes fail or when the note is open in two tabs. When the storage is slow, a note that you just left can open up to 2 seconds later. ([PR 1206](https://github.com/tidynotebook/tidynotebook/pull/1206))
- **Discard** in **Needs attention** now says that the note keeps its text, and the app sends that text again when you next open the note. Before, when another device had renamed the note, the note could show words that were only on this device until you typed again. ([PR 1207](https://github.com/tidynotebook/tidynotebook/pull/1207))
- After a tab closes or crashes, another open tab of the same browser now sends the waiting changes in a few seconds, and in about 13 seconds at most. Before, this could take up to 40 seconds. The time stays as it was in an old browser, while a tab still runs the earlier version, or when the browser does not tell the app that the tab closed. ([PR 1208](https://github.com/tidynotebook/tidynotebook/pull/1208))
- A write to this device now stays complete when the app reads its data at the same moment. Before, in rare cases, the end of the write came later, and the app did not show the change at once. ([PR 1209](https://github.com/tidynotebook/tidynotebook/pull/1209))
- Words that you typed directly before a crash of the browser now go to the server when you next open the app with a connection, for 20 notes at most at each start. Before, they stayed on this device until you opened the same note again. This needs a current browser. ([PR 1210](https://github.com/tidynotebook/tidynotebook/pull/1210))
- **Sign out** now also sends the words that you typed last, and it asks you what to do when some of them are not on the server after 2 seconds. When your device did not store the last words, for example because it is full, the app tells you this before it signs out, in the window where you sign out. Before, it could sign out and not tell you in these cases. ([PR 1210](https://github.com/tidynotebook/tidynotebook/pull/1210))
- When another person or device deletes a note for good and your device has text of it that was not sent, that text is now in **Needs attention** until you save it as a new note or discard it. Before, it was removed without a message. When you delete the note for good yourself on this device, nothing of it stays there. ([PR 1211](https://github.com/tidynotebook/tidynotebook/pull/1211))
- A move of many long notes now writes its search index in small parts, so it does not end with an error because one step takes too long. ([PR 1218](https://github.com/tidynotebook/tidynotebook/pull/1218))

### Operator changes

- The mail library has a new major version. If you use `TIDYNOTEBOOK_SMTP_URL`, `smtp://` with port 465 now uses TLS from the start. `TIDYNOTEBOOK_MAIL_FROM` must hold a correct address, because the library no longer repairs a wrong one. ([PR 1547](https://github.com/tidynotebook/tidynotebook/pull/1547))
- With Sentry on, each error, request time, log and metric has the tag `app_version` with the version that a person sees in the app, such as `0.39.0+ff86c32d`. An error in the browser now has the release and the version of the open page, and not those of the server. The attribute `service.version` of a log no longer arrives as `[redacted]`. See [Operations](docs/guide/operations.md#send-errors-to-sentry). ([PR 1543](https://github.com/tidynotebook/tidynotebook/pull/1543))
- With Sentry on, the server sends one named report for an outage that lasts, and at most 50 errors a day. ([PR 1514](https://github.com/tidynotebook/tidynotebook/pull/1514))
- After an update, the server is now ready in a few seconds, also with many notes. In a test with 20,000 notes, the start took 4 seconds and not 101 seconds. Before, the server read each note at each start. Now it updates the search data and the tags of old notes in the background when people use a workspace, and the workspaces take turns. After the restore of an old backup, a search can miss notes until this work ends. ([PR 1297](https://github.com/tidynotebook/tidynotebook/pull/1297), [PR 1314](https://github.com/tidynotebook/tidynotebook/pull/1314))
- A sign-out in the browser no longer writes the log events `database.query_failed` and `auth.failed` when an AI app is connected. As before, the app stays connected. ([PR 1204](https://github.com/tidynotebook/tidynotebook/pull/1204))
- A link to the sign-up page can have a channel tag, such as `/signup?ref=hn`. The usage event `account.signed_up` has the new property `ref` with the tag, or `none`, for a sign-up by email and with Google. A link without `ref` counts for its `utm_source`. A server with analytics off still records and sends nothing. See [Product analytics](docs/guide/analytics.md#see-which-link-brings-sign-ups). ([PR 1164](https://github.com/tidynotebook/tidynotebook/pull/1164))
- The container image is about 19 % smaller, 119 MB in place of 148 MB. An upgrade with the same Node release, base image and dependencies downloads about 17 MB in place of 62 MB. The image holds the Node program only, without npm. ([PR 1104](https://github.com/tidynotebook/tidynotebook/pull/1104))
- The container command `/app/entrypoint.sh features` turns a feature off without a restart: open sign-up, the Turnstile check of a sign-up, product analytics, the archive intake or the archive cleanup. Each server process obeys a change in about 5 seconds. See [Operations](docs/guide/operations.md#turn-a-feature-off-without-a-restart). ([PR 1107](https://github.com/tidynotebook/tidynotebook/pull/1107))
- The server can answer Prometheus metrics of its requests, database connections, live connections and reminder queue. Set `TIDYNOTEBOOK_OPERATOR_PORT` and read `GET /metrics` on that private port. The main port does not answer it. See [Operations](docs/guide/operations.md#metrics). ([PR 1151](https://github.com/tidynotebook/tidynotebook/pull/1151))
- The server log has the new events `mail.failed`, for each message that the mail service refuses, and `mail.quota_near`, when the sent messages of an installation that limits new accounts come near the quota of its mail service. The value `signup_day` of `mail.budget_exhausted` is gone. ([PR 1166](https://github.com/tidynotebook/tidynotebook/pull/1166))
- `TIDYNOTEBOOK_ADDRESS_MAIL_LIMIT_MAX` now counts all spellings of one mailbox together, such as `a.b@gmail.com` and `ab@gmail.com`. ([PR 1166](https://github.com/tidynotebook/tidynotebook/pull/1166))
- The log has the new record `oauth.refresh_repeated` when an AI app uses an old refresh token again. It holds the result and the age of the token, and no token, app or account. The limit of 1000 registered AI apps now counts only the apps that nobody connected. ([PR 1168](https://github.com/tidynotebook/tidynotebook/pull/1168))
- A server process that answers nothing for 120 seconds now ends itself, so that the container platform starts a new one. The exit code is 137. After 10 seconds, the log names the place in the code with `process.stalled`, and `process.stall_ended` gives the outcome. The new setting `TIDYNOTEBOOK_STALL_LIMIT_MS` changes the time, and `0` turns the restart off. The image now holds the init process `tini`, which starts the server. See [Operations](docs/guide/operations.md#when-the-server-stops-answering). ([PR 1173](https://github.com/tidynotebook/tidynotebook/pull/1173))
- `/health/reminders` no longer fails when only one person gives no receipt or a late one, for example with a computer that is off. A receipt that comes more than one hour late counts no more. The log event `notifications.health` has the new number `receiptFailureRecipients`, and its `lateReceipts` counts only the notifications of the last hour. Lost and late receipts count together, and late receipts count only for devices that confirmed a push before. ([PR 1172](https://github.com/tidynotebook/tidynotebook/pull/1172))
- `/health/reminders` no longer fails when a push subscription or a different channel of one or two people does not exist any more, which is the answer 404 or 410 of its service. It fails when at least 3 people have this answer in one hour and they are at least half of all people with a delivery in that hour. A different refusal, such as 401 or 403 for a wrong VAPID key, still fails it. The numbers `failedAttempts` and `deadLetters` of the log event `notifications.health` do not count this answer. The new number `goneRecipients` counts the people with this answer, and `finishedRecipients` counts all people with a delivery. ([PR 1175](https://github.com/tidynotebook/tidynotebook/pull/1175))
- The server sends no trace of `GET /api/operator/events` to Sentry. ([PR 1175](https://github.com/tidynotebook/tidynotebook/pull/1175))
- The log record `http.request.completed` of a refused request has the new field `problemCode`, such as `consent_required`. It holds the code only, and no text of the request. A change of the legal documents by an administrator now reaches each open app at once. ([PR 1176](https://github.com/tidynotebook/tidynotebook/pull/1176))
- The field `problemCode` of the log record `http.request.completed` now also has the standard OAuth error code when an OAuth route answers a request with an error status, such as `invalid_grant` from the token endpoint. A code that is not standard shows as `oauth_error_other`. A refusal that the authorization endpoint sends as a redirect, or as an address in an answer with status 200, has no code.
- A save of a note now works while the server moves a very large folder in the same workspace. Before, a move of 1,000 notes could make each such save fail until the move ended. ([PR 1212](https://github.com/tidynotebook/tidynotebook/pull/1212))

### Security

- The check of an uploaded picture now runs in a sandbox with a memory limit. It has no access to other files, the network or the settings of the server. ([PR 1241](https://github.com/tidynotebook/tidynotebook/pull/1241))

## 0.38.40 - 2026-12-22

### Fixed

- A note that the server already saved no longer goes to **Needs attention** when the answer to its save is lost on the way. ([PR 1074](https://github.com/tidynotebook/tidynotebook/pull/1074))
- A device no longer stops its saves when it sends a note that the server already holds. Before, the server answered each try with an error, and no later note of that device reached the server. ([PR 1085](https://github.com/tidynotebook/tidynotebook/pull/1085))
- A browser tab that closes while it records the answer to several saves no longer sends the saved notes a second time. ([PR 1086](https://github.com/tidynotebook/tidynotebook/pull/1086))
- The caret of an empty checklist, bullet or numbered item now stands where the text starts, and not on the edge of the checkbox. ([PR 1094](https://github.com/tidynotebook/tidynotebook/pull/1094))
- In Chrome and other Chromium browsers, the text of a nested list item no longer stands under its checkbox or bullet. ([PR 1094](https://github.com/tidynotebook/tidynotebook/pull/1094))
- With Sentry on, the stack of a server error now names the TypeScript file and line. Before, it named the compiled JavaScript file and line. ([PR 1095](https://github.com/tidynotebook/tidynotebook/pull/1095))
- In Settings, the three-dot icon at the end of a row, such as a row of **Users**, now stands in the center of its hover surface. ([PR 1096](https://github.com/tidynotebook/tidynotebook/pull/1096))

### Operator changes

- The server does not start with the database password of local development when another computer can reach it. This password is public. Set a password of your own. ([PR 1080](https://github.com/tidynotebook/tidynotebook/pull/1080))

## 0.38.39 - 2026-12-18

### Fixed

- A note in the sidebar no longer shows **Local** for a moment each time you change it. **Local** now shows only when the change cannot go to the server, for example when you are offline, or when it waited more than a few seconds. The name of the note no longer moves. ([PR 1069](https://github.com/tidynotebook/tidynotebook/pull/1069))

### Security

- Node.js 26.15.1 fixes a critical vulnerability in `JSON.parse` (CVE-2026-143945). With an earlier Node.js 26 release, a remote client that sends malformed JSON can stop the server, and can possibly run code on it. Update each self-hosted server. ([PR 1070](https://github.com/tidynotebook/tidynotebook/pull/1070))

## 0.38.38 - 2026-12-17

### Changed

- On a phone, the task details have an **Edit** button. ([PR 1067](https://github.com/tidynotebook/tidynotebook/pull/1067))

### Fixed

- On a phone, a tap on a task opens its details each time, from the top, with the title and the description. Before, most taps only selected the task. A tap near the bell, the repeat mark or the link opened the details, but could scroll past the title and the description. ([PR 1067](https://github.com/tidynotebook/tidynotebook/pull/1067))
- On a phone, Back closes the task details. Before, they stayed open with no task. ([PR 1067](https://github.com/tidynotebook/tidynotebook/pull/1067))
- A second change of a task soon after the first one is saved. Since 0.38.36, the server could refuse it, and the list then showed the first change again with the message that a task change could not be saved. ([PR 1067](https://github.com/tidynotebook/tidynotebook/pull/1067))

## 0.38.37 - 2026-12-17

### Changed

- The app starts faster, most of all on a phone. The task list is ready about 0.9 seconds earlier on a slow connection, and a note of 50 KB opens about 2.7 seconds earlier. The first screen loads fewer files and less code. ([PR 1065](https://github.com/tidynotebook/tidynotebook/pull/1065), [PR 1063](https://github.com/tidynotebook/tidynotebook/pull/1063))
- A hidden tab no longer asks the server for updates, and it still sends your unsent changes. A visible tab that nobody uses does much less work. The page reads the changes when you return. ([PR 1065](https://github.com/tidynotebook/tidynotebook/pull/1065))
- A device that was away for a long time downloads only the notes that changed, and not every note. The first full download after this update still reads every note one time. ([PR 1062](https://github.com/tidynotebook/tidynotebook/pull/1062))
- The server answers faster, most of all after a quiet time, because each request needs fewer round trips to the database. ([PR 1064](https://github.com/tidynotebook/tidynotebook/pull/1064))
- The server starts faster and uses less memory. ([PR 1063](https://github.com/tidynotebook/tidynotebook/pull/1063))
- On a phone, the notice of a note that updates is shorter: **You can edit after the update.** The text below the notice no longer moves. ([PR 1065](https://github.com/tidynotebook/tidynotebook/pull/1065))

### Fixed

- The first sync continues on a slow connection when you close the app early. Before, a page that closed every few seconds could never finish it. ([PR 1062](https://github.com/tidynotebook/tidynotebook/pull/1062))
- The first sync no longer stops when another device edits a note at the same time. ([PR 1062](https://github.com/tidynotebook/tidynotebook/pull/1062))
- A tab that continues after a pause can no longer write older notes and tasks over the newer state that another tab stored on the device. ([PR 1062](https://github.com/tidynotebook/tidynotebook/pull/1062))
- Devices that start their first sync at the same time fail less often. ([PR 1064](https://github.com/tidynotebook/tidynotebook/pull/1064))

### Security

- Updated dependencies remove three known vulnerabilities. ([PR 1063](https://github.com/tidynotebook/tidynotebook/pull/1063))

## 0.38.36 - 2026-12-17

### Changed

- A thin line grows below the name or the description of a task when you click it, in the editor and in the new task form, so you see which field you edit. ([PR 1060](https://github.com/tidynotebook/tidynotebook/pull/1060))
- The name, the description, the priority, the deadline and the other fields of the task editor have even spaces between them, on a phone and on a desktop. ([PR 1060](https://github.com/tidynotebook/tidynotebook/pull/1060))
- The editor of a task in the list has the buttons **Save** and **Cancel**, on a phone also beside **More details**. **Save** and Enter write all changes at once. **Cancel** and Escape discard them. Before, the editor had no button to save: it saved after a pause, when a field lost the focus, when you chose a value, and on Escape. A click outside the editor now closes it only when nothing changed. ([PR 1060](https://github.com/tidynotebook/tidynotebook/pull/1060))

### Fixed

- The task details show the full title and the full description of the selected task. The description keeps its line breaks, and its web and email addresses are links. Before, the details cut a long title to one line, and you could read the full description only in the editor of the task. ([PR 1059](https://github.com/tidynotebook/tidynotebook/pull/1059))

## 0.38.35 - 2026-12-16

### Fixed

- The page syncs again when you return to it from another application. Before, a phone could close the local database of the page in the background. The page then sent nothing and showed no new tasks or notes until you loaded it again. ([PR 1057](https://github.com/tidynotebook/tidynotebook/pull/1057))
- A request that lost its connection in the background now ends 10 seconds after you return, and the page sends it again. Before, the page could wait for two minutes. ([PR 1057](https://github.com/tidynotebook/tidynotebook/pull/1057))

## 0.38.34 - 2026-12-16

### Fixed

- The tasks show at once on a device that opens a workspace for the first time. Before, the tasks waited until the device had stored every note. On a slow connection the list stayed empty and said **Nothing left for today**, and a page that closed before the end started again on the next visit. The page now reads the open tasks with one request when it opens, and says that it loads until they arrive. ([PR 1055](https://github.com/tidynotebook/tidynotebook/pull/1055))
- The header says **Still syncing** while the first sync of a device runs, and **Not synced yet** when the device cannot reach the server. Before, both said **Not updated**. ([PR 1055](https://github.com/tidynotebook/tidynotebook/pull/1055))

## 0.38.33 - 2026-12-16

### Fixed

- The title of a task keeps its size when you edit the task in the list. The title in the list is now 14 px on a 20 px line, the size of the title field, so the text no longer becomes smaller. The title also keeps its place. Before, it moved up and to the left. ([PR 1053](https://github.com/tidynotebook/tidynotebook/pull/1053))
- The check box of a task stays on the screen when you edit the task in the list. A click on it saves your changes and completes the task. ([PR 1053](https://github.com/tidynotebook/tidynotebook/pull/1053))
- The priority and the deadline of a task keep their order when you edit the task in the list. ([PR 1053](https://github.com/tidynotebook/tidynotebook/pull/1053))

## 0.38.32 - 2026-12-13

### Fixed

- The Google account button on the sign-in and sign-up pages no longer shows inside a white box in the dark theme in Chrome. The button also keeps the width of the **Sign in** button when the page changes width, for example after you turn a tablet. ([PR 1051](https://github.com/tidynotebook/tidynotebook/pull/1051))

## 0.38.31 - 2026-12-13

### Added

- The Google account button, off by default. An installation with the sign-in with Google that sets `TIDYNOTEBOOK_GOOGLE_ACCOUNT_BUTTON=true` shows the button of Google Identity Services on the sign-in and sign-up pages in Chrome and Edge. When the Google account of the browser signed in to the installation with Google before, the button shows its name, email address and picture, and one click signs in. Other browsers, and pages where the script of Google does not load, keep **Continue with Google**. The page never shows the One Tap window. The server verifies the ID token with the Google provider of Better Auth, and the same rules apply as in the redirect flow. Before you turn it on, add the origin of the installation under **Authorized JavaScript origins** of the Google client. With the button on, the pages load a script and a frame from `accounts.google.com` for each visitor, so update your privacy notice. `getSetupStatus` has the new required member `googleAccountButton`. `signInWithProvider` takes an optional `idToken` and can answer the signed-in user. The new problem codes are `provider_address_unverified`, `provider_account_not_linked` and `mailbox_taken`. The privacy notice template names Google and Cloudflare Turnstile when the installation uses them, and says which pages load their scripts. See [Sign in with Google](docs/guide/google-sign-in.md). ([PR 1049](https://github.com/tidynotebook/tidynotebook/pull/1049))

### Changed

- A Google sign-in that finds an account with a different address of the same inbox now shows a clear sentence: "Your inbox already has a Tidy Notebook account with a different address, for example with other dots or a + tag. Sign in with that address and its password." The old sentence said "another spelling of this email address". ([PR 1046](https://github.com/tidynotebook/tidynotebook/pull/1046))
- The **Continue with Google** button shows the standard Google G before its words. The image comes from the installation, so the page sends no request to Google for it. ([PR 1048](https://github.com/tidynotebook/tidynotebook/pull/1048))
- The page that asks you to accept new terms, and the page of a locked account, show **Export notes** and **Delete account** side by side at the same width. On a narrow screen each button takes the full width. ([PR 1047](https://github.com/tidynotebook/tidynotebook/pull/1047))

## 0.38.30 - 2026-12-13

### Added

- Sign in with Google. An installation that sets `TIDYNOTEBOOK_GOOGLE_CLIENT_ID` and `TIDYNOTEBOOK_GOOGLE_CLIENT_SECRET` (or `TIDYNOTEBOOK_GOOGLE_CLIENT_SECRET_FILE`, which `docker/compose.google.yaml` mounts) shows **Continue with Google** on the sign-in and sign-up pages. A Google identity joins the account of the same address only when Google reports the address as verified and the account has a confirmed address. A new Google identity gets an account only when the installation takes open sign-ups, so an invitation installation lets nobody in without an invitation. Locked accounts stay locked. The server keeps no Google token. `getSetupStatus` has the new required member `googleSignIn`, the new `signInWithProvider` operation (`POST /api/auth/sign-in/social`) starts the sign-in, and the `account.signed_up` event has the new method `google`. See [Sign in with Google](docs/guide/google-sign-in.md). ([PR 1044](https://github.com/tidynotebook/tidynotebook/pull/1044))

### Changed

- Open sign-up asks for the password one time. The sign-up form now asks for the email address only. The link in the verification email opens **Set your password**: it shows the address, asks for the password and, when the installation names its terms and privacy notice, for consent. That step makes the account and signs the person in, on any device. Nobody can choose the password of an address before its mail proves it, so the account pre-hijacking fix of GHSA-qvx7-45f8-c4pq stays in place without a second password prompt. The new `readVerification` operation (`POST /api/registrations/verification/state`) answers the address of a link and whether its account exists. `verifyAddress` needs the password, and the consent when documents exist, at the first use, and it starts the session of the new account. `signUpAccount` ignores the `password` and `consent` members, which are now deprecated. Links sent before the update still open, and they ask for the password. The short-lived browser cookie that let the sign-up browser continue is removed. ([PR 1043](https://github.com/tidynotebook/tidynotebook/pull/1043))

## 0.38.29 - 2026-12-12

### Fixed

- The focus ring no longer shows while you type, use arrow keys in the editor, use a shortcut such as Ctrl+P, press Escape, click, or when the app moves the focus itself (a dialog that opens or closes, a menu, a route change). It shows when you move the focus with Tab or Shift+Tab, or with an arrow, Home, End, Page Up or Page Down key on a control that is not a text field. The editor surface and the active table cell no longer get an outline, and the ring is thinner (1.5px with a 1px offset). ([PR 1028](https://github.com/tidynotebook/tidynotebook/pull/1028))

- `GET /health/reminders` no longer answers 503 for one push whose device sends no delivery receipt, or a late one. A single offline device kept the monitor at 503 for up to one hour. The route now answers 503 for receipts only on a systemic failure: at least 3 receipt gaps (or late receipts) in the last hour, and at least half of the monitored pushes. The other checks do not change.

## 0.38.28 - 2026-12-12

### Changed

- The code no longer uses the old code name `notesapp` where a rename is safe. The workspace packages are now `@tidynotebook/*` and the root package is `tidynotebook`. The server start log and the error text of the server, the sync engine, the editor and the operations scripts start with `Tidy Notebook` (for example `Tidy Notebook: listening on ...`, was `notesapp: listening on ...`). The user of the image is now `tidynotebook`, with the same uid and gid 10001, so the owner of existing files does not change. The Compose project of the test services is now `tidynotebook-test`, the local image tags are `tidynotebook:latest` and `tidynotebook-local:latest`, and temporary folders, build placeholders, test probes and type names use the new name. The source of the social card moved to `packages/ui/assets/social-card.svg`, and the old design mockups in `docs/design` are removed. These names keep the old code name, because a rename needs a migration or breaks a running installation: the PostgreSQL database `notesapp`, its roles, functions and session settings, the advisory lock and listen names, the session cookies, the browser database and storage keys, the service worker caches, locks and messages, the `notesapp-*` and `x-notesapp-*` HTTP headers, the `x-notesapp-*` contract extensions, the key derivation purposes of sealed values, the `data-notesapp-*` attributes that themes can target, and the storage paths `/var/lib/notesapp`, `/etc/notesapp` and `/srv/notesapp`. ([PR 1021](https://github.com/tidynotebook/tidynotebook/pull/1021))

- The `type` of every API problem body is now the address of its code on the new guide page [API problem types](https://docs.tidynotebook.com/problems/), for example `https://docs.tidynotebook.com/problems/#not_found` (was `https://notesapp.invalid/problems/not_found`). The `published_link_unavailable` refusal of the reader path states the new address in the contract. The `code` member does not change, and it stays the member that a program compares; the generated client and the web app never compare `type`. The guide page lists every code with its title, and a unit test holds the page to the codes of the server. On the documentation site, a bare fragment such as `#not_found` now scrolls to its heading. The contact of the API contract is now the issue tracker of the repository, and the internal identifier of the shared contract definitions no longer names the old code name. ([PR 1020](https://github.com/tidynotebook/tidynotebook/pull/1020))

## 0.38.27 - 2026-12-12

### Changed

- Every setting of the server, the image, the Compose files and the documentation site now starts with `TIDYNOTEBOOK_` in place of `NOTESAPP_`, for example `TIDYNOTEBOOK_ORIGIN`. Update `.env` and any platform settings. The old names still work: when a new name is not set, the server, the migration, the command line tools, the entry point of the image and the health check read its old name, and the new name wins when both are set. At each start, the server and the migration write one warning that names the old settings in use, never their values. `deploy/compose.yaml` and the optional values of `docker-compose.yml` also read an old name from `.env`. The values that `docker-compose.yml` requires, such as `TIDYNOTEBOOK_SECRETS_DIR` and `TIDYNOTEBOOK_ORIGIN`, must use the new name, because Compose cannot fall back to a second required name; its error names the new setting. The image no longer sets `TIDYNOTEBOOK_HOST`, `TIDYNOTEBOOK_PORT` and `TIDYNOTEBOOK_STORAGE_ROOT` with `ENV`: its entry point sets the same defaults after it reads the old names, so an old `NOTESAPP_HOST` still wins over the default. ([PR 1018](https://github.com/tidynotebook/tidynotebook/pull/1018))

## 0.38.26 - 2026-12-12

### Added

- A new self-hosted installation asks for a one-time setup code before it makes the first account. The `init` service of `deploy/compose.yaml` writes the code to `data/secrets/setup_code`. While no account exists, the server prints it once at each start: find it with `docker compose logs app | grep 'setup code'`. The setup screen asks for it, and `createOwner` refuses a missing or wrong code with `403 setup_code_invalid`. After the first account exists, the code has no use. The server reads it from `NOTESAPP_SETUP_CODE` or `NOTESAPP_SETUP_CODE_FILE`. An installation that names neither, such as the hosted service, does not change. `getSetupStatus` states `setupCodeRequired`. ([PR 1016](https://github.com/tidynotebook/tidynotebook/pull/1016))

### Changed

- `deploy/compose.yaml` now publishes the app on every network interface, because the setup code protects a new installation. Set `NOTESAPP_BIND_HOST=127.0.0.1` in `.env` to keep it on this host only. ([PR 1016](https://github.com/tidynotebook/tidynotebook/pull/1016))

## 0.38.25 - 2026-12-12

### Fixed

- On a published note, the language label of a code block no longer covers the first line of code. The bare code block padding of the note body was as specific as the top room of the shared code figure recipe and came later, so the block lost the room for its label. The published page now gives a code figure its top padding with a more specific selector, as the documentation site does since PR 1003. The code keeps its syntax highlighting. The template preview and the print view keep the label above the code, so they did not have this problem. ([PR 1014](https://github.com/tidynotebook/tidynotebook/pull/1014))

## 0.38.24 - 2026-12-12

### Changed

- Update the server runtime dependencies to their latest stable releases: `@modelcontextprotocol/server` 2.5.0, `nodemailer` 10.6.5 and `@aws-sdk/client-s3` 3.1187.0. `@better-auth/utils` stays at 0.5.2, because `better-auth` 1.7.30, its latest stable release, requires exactly 0.5.2. With 0.5.3, the server had two copies of `@better-auth/core` with different database adapter types, and the typecheck failed. ([PR 1011](https://github.com/tidynotebook/tidynotebook/pull/1011))
- The first-screen bundle budget now measures only real code. Before gzip, the measurement replaces the content hash in each built file name with one constant, so a change to a lazy chunk no longer moves the first-screen size by tens of bytes. The same main build now measures 304591 gzip bytes for Tasks and 300559 for Notes (was 308213 and 304026). The owner set the budget to 305152 bytes, the next KiB with 561 bytes of room (was 308224). `pnpm perf:bundle` and the web build test use the same measurement. ([PR 1012](https://github.com/tidynotebook/tidynotebook/pull/1012))
- One server process now opens at most 33 PostgreSQL connections, not 44. The identity and content pools go from 10 to 8 connections, the attachment pool from 4 to 2, the coordination pool from 4 to 3, the import lock pool from 4 to 2, the registration lock pool from 2 to 1, and the auth pool from 5 to 4. Two replicas and the other services of a hosted installation then stay inside the 100 connections of a default PostgreSQL. In local load runs (16 concurrent readers, and 200 devices of the sync notices with a reconnect of all at once) the p95 times did not change. The start log now states the number in the line `notesapp: this process opens at most 33 PostgreSQL connections`. ([PR 1007](https://github.com/tidynotebook/tidynotebook/pull/1007))
- The server no longer traces the requests that come often and show nothing new in a trace: the sync feed poll (`GET /api/workspaces/{workspaceId}/sync/changes`), the sync notice stream, the sync protocol read, the session read (`/api/auth/get-session`), the event intake (`/api/ingest`) and the static files. Before, these requests used most of the Sentry span quota of the hosted service. The request metrics still count them. ([PR 1006](https://github.com/tidynotebook/tidynotebook/pull/1006))

### Fixed

- When a hosted installation has sent its 60 sign-up messages of the day, a sign-up is now refused with 429 and the problem code `sign_ups_paused`, and the sign-up form shows "Sign-ups are paused for today. Try again tomorrow." Before, the form showed the usual "Open the link in your mail" page, the server made a pending account, and no verification message left. The check runs after the Turnstile check, the proof of work and the breach check and before the address is read, so a refused request takes no message of the budget and the answer is the same for every address. ([PR 1008](https://github.com/tidynotebook/tidynotebook/pull/1008))

## 0.38.23 - 2026-12-12

### Added

- Self-host with one file and one command. Each release attaches `compose.yaml`, which runs the published image of that release with no build. Run `docker compose up -d` in an empty folder and open `http://localhost:3000`. On the first start, a one-time `init` service writes the passwords and keys to `data/secrets` and never replaces them. Migrations run before the app starts. All data is in `./data`. The app listens on the loopback address only. Mail, S3 storage and HTTPS with Caddy are off until you turn them on. The release workflow fails when `deploy/compose.yaml` does not name the tag, and a new workflow attaches the file to the published release. The self-hosting guide is shorter: the quick start, upgrade and version pages are now part of the self-hosting page. ([PR 1004](https://github.com/tidynotebook/tidynotebook/pull/1004))

### Changed

- The user and developer guides are shorter and use the Google developer documentation style. Pages are merged, and new pages cover search, the account, troubleshooting and the MCP tools. The MCP tool table and the Settings table are made from the code, and a test keeps them current. Code blocks have syntax colours. A pull request check fails when a user-facing change does not change a guide page. ([PR 1003](https://github.com/tidynotebook/tidynotebook/pull/1003))

## 0.38.22 - 2026-12-12

### Added

- CI checks the plugin package against the MCP tools. A test fails when a tool needs an OAuth scope that the plugin does not request, or when the plugin requests a scope that the server does not support. A second test fails when a positive review case names a tool that does not exist, or a tool that needs a plan feature such as publishing. ([PR 997](https://github.com/tidynotebook/tidynotebook/pull/997))

### Changed

- The repository holds only the Markdown that the product or the platform needs. Decision records, design notes, development notes and the manual browser test notes are removed. `CONTRIBUTING.md` now gives only the build, test and pull request steps. The lint check `tools/check-markdown-files.mjs` replaces `tools/check-agent-files.mjs` and refuses a Markdown file outside its allowlist. CI no longer has a separate path for changes to documents only. ([PR 996](https://github.com/tidynotebook/tidynotebook/pull/996))

### Fixed

- Task rows on a phone no longer have a large gap between the task box and the title. The 44 px touch targets of the task box and of the actions button were part of the layout, so the box was 14 px in from the content edge and 22 px from the title, and the actions glyph was 14 px in from the other edge. Now the box and the actions glyph are on the two content edges and the title starts 12 px after the box, on a phone and on a desktop. Both touch targets stay 44 px and go into the page gutter, and the box target stops at the title. The task title is now 16 px on a 24 px line (`--text-task-title`), the size of the 16 px task box and of note text, and the box and the actions stay on the centre of the first title line. The task facts keep their size. At 360 px, more task facts fit on one line. The phone sheet close button and the task actions use one icon button edge token. ([PR 1001](https://github.com/tidynotebook/tidynotebook/pull/1001))
- Remove the plan names from the publishing text of OpenAI plugin package 0.2.6. The listing now says that publishing is available on some plans, because the portal review does not allow pricing or subscription offers in the description. ([PR 998](https://github.com/tidynotebook/tidynotebook/pull/998))

## 0.38.21 - 2026-12-12

### Fixed

- Request the task scopes in OpenAI plugin package 0.2.5, so the consent screen can grant task access and the task tools work in ChatGPT. Replace the publish review case with a rename case that works on the Free plan. ([PR 994](https://github.com/tidynotebook/tidynotebook/pull/994))
- The usage write of each server process now waits up to 4.5 seconds for a lock, with a statement limit of 5 seconds, as the notification work does. All processes write the same installation row of the month. On 12 December, during slow disk commits in the nightly window, the write waited more than the standard 650 ms ten times, stopped with `lock_timeout`, and wrote `maintenance.failed` each time. These records fired the Database health alert of the Sentry project. No count was lost, because a failed write keeps its sums for the next one. A write that still stops at a lock wait now writes `maintenance.retry` at `info` level. Other failures, and any failure of the last write of a stopping process, still write `maintenance.failed`. ([PR 993](https://github.com/tidynotebook/tidynotebook/pull/993))

## 0.38.20 - 2026-12-11

### Fixed

- Accept an OAuth client ID metadata document that prefers `private_key_jwt` but also allows `none`, such as the one of the OpenAI plugin portal. The client is public: PKCE stays required, and the token endpoint still refuses client assertions. A document that does not allow `none` now gets a clear `invalid_client` description, not a network error message. ([PR 990](https://github.com/tidynotebook/tidynotebook/pull/990))

## 0.38.19 - 2026-12-11

### Fixed

- Use OAuth dynamic client registration in OpenAI plugin package 0.2.4 so OpenAI can connect with a supported client authentication method. ([PR 986](https://github.com/tidynotebook/tidynotebook/pull/986))
- Stop advertising OAuth client ID metadata documents in the authorization server metadata, so new clients such as the OpenAI plugin portal use dynamic client registration. Existing grants with a URL client ID keep working and can refresh. ([PR 987](https://github.com/tidynotebook/tidynotebook/pull/987))

## 0.38.18 - 2026-12-11

### Fixed

- Let OAuth clients omit the resource indicator when connecting to the single configured MCP server. Token exchange and refresh keep the resource from the stored grant. ([PR 983](https://github.com/tidynotebook/tidynotebook/pull/983))
- Remove subscription plan names from the OpenAI listing description in plugin package 0.2.3. ([PR 983](https://github.com/tidynotebook/tidynotebook/pull/983))

## 0.38.17 - 2026-12-11

### Added

- Serve the OpenAI plugin domain verification token on the MCP host when an operator sets `NOTESAPP_OPENAI_APPS_CHALLENGE`. ([PR 980](https://github.com/tidynotebook/tidynotebook/pull/980))

### Fixed

- Include the production OAuth authorization and token URLs in Tidy Notebook plugin package 0.2.2 for OpenAI directory validation. ([PR 979](https://github.com/tidynotebook/tidynotebook/pull/979))

## 0.38.16 - 2026-12-11

### Changed

- Update the Sentry SDK to its latest stable release: `@sentry/node` 11.26.0 and `@sentry/browser` 11.26.0. The other `@sentry` packages follow at 11.26.0, except `@sentry/conventions`, which stays at 0.38.0. ([PR 976](https://github.com/tidynotebook/tidynotebook/pull/976))

## 0.38.15 - 2026-12-11

### Fixed

- After a long time away, the application now checks with the server before it shows your notes as current. On a cold open, and when the application comes back after one minute or more out of view, the header shows **Updating** and note edits stop until the check ends. If the check takes more than 15 seconds, or the device is offline, edits are allowed again and the header shows the last update time, for example **Updated 3 days ago**. A device that is many days behind now gets one snapshot in place of a long replay of each change: in a test with 12,000 changes to catch up and 80 ms network delay, the update takes about 1 second and 22 requests, not 25 seconds and 145 requests. Before, a tablet that was not used for some days showed old notes with no sign that they were old. ([PR 971](https://github.com/tidynotebook/tidynotebook/pull/971))

## 0.38.14 - 2026-12-11

### Fixed

- An open tab and an installed application now find a new version without a reload. The application asks the server for a new worker when it becomes visible, when the device is online again, and each hour while it is visible, at most once in five minutes. Before, the browser looked only when a page loaded, so an open tab, or an installed iPhone application that iOS resumed from memory, kept the old version for hours after a release and did not show the update notice. The update still waits until you select **Update now**. ([PR 968](https://github.com/tidynotebook/tidynotebook/pull/968))
- In the inline task editor, the description field now has the smaller muted text of the description in a task row, and the task name keeps the strong text of the row title. Before, both fields had the strong text colour, so the two fields looked like one field. The description placeholder is now slanted, so an empty description is different from a written one and from the task name placeholder. ([PR 967](https://github.com/tidynotebook/tidynotebook/pull/967))

## 0.38.13 - 2026-12-11

### Fixed

- Sentry now resolves the stack of a browser error report by debug ID. The web build writes a debug ID, taken from the SHA-256 of each script, into the source map of the script and into `web/dist/debug-ids.json`, and it does not change the served scripts. The server adds the debug IDs of its own build to each browser report and drops any debug IDs that the browser sends. Before, Sentry matched a frame by its path only, and the stack of a staging report stayed minified. ([PR 963](https://github.com/tidynotebook/tidynotebook/pull/963))

### Security

- Update `cross-spawn` to 7.1.2 for the Windows command injection and argument injection fixes. The SDK code generator and the MCP conformance test tool use it. `@hey-api/shared` 0.5.0 pins 7.0.6, so an override sets 7.1.2 for it. ([PR 961](https://github.com/tidynotebook/tidynotebook/pull/961))

## 0.38.12 - 2026-12-11

### Fixed

- `tools/upload-source-maps.mjs` now runs the Sentry CLI `sentry@4.7.0` itself. Before, it ran `@sentry/cli@4.7.0`, which is only a shim that runs `npx -y sentry` with no version, so the upload could use a newer CLI. The script now also sets `SENTRY_FORCE_ENV_TOKEN=1`, so the CLI uses `SENTRY_AUTH_TOKEN` and not a stored personal login of the machine. ([PR 957](https://github.com/tidynotebook/tidynotebook/pull/957))
- On a phone, the facts of a task row that wrap to a second line now sit one text line apart. Before, each mark that opens a side panel field, such as the reminders or the repeat rule, took the 44 px touch target height, so "Every 2 days" moved a full row below the date and the row showed a large gap. The mark now keeps its 44 px touch target as an invisible area around the text. All task rows now have the same space between the title and the facts. The task box and the actions menu stay on the title line in every row. On a phone, the row padding holds their touch targets. ([PR 959](https://github.com/tidynotebook/tidynotebook/pull/959))
- The optional Sentry adapter now sends the scrubbed statement of each database span as its description, in the `sentry.description` attribute. Since 0.38.11 the span sends no statement attribute, so Sentry gave the span no description, and Queries insights and the N+1 Query detector had no data. The description is the same text as the span name, with each quoted literal replaced by `'?'`. A description that the SDK or an integration sets is never sent. ([PR 958](https://github.com/tidynotebook/tidynotebook/pull/958))
- `tools/upload-source-maps.mjs` now uploads with the URL prefix `~/assets/`. The Sentry CLI joins the prefix and the file name with no separator, so the prefix `~/assets` stored paths such as `~/assetsclock.js`. No path matched a served file, so Sentry did not resolve the browser stack traces of 0.38.10 and 0.38.11. The script also passes `--no-rewrite`. Before, the CLI wrote a debug ID snippet into each file before the upload, so the uploaded maps did not match the columns of the served files. ([PR 960](https://github.com/tidynotebook/tidynotebook/pull/960))

## 0.38.11 - 2026-12-11

### Fixed

- The server now gives a database write a client deadline of at least 5 seconds, as it does for a `COMMIT` since 0.38.8. A write is an `INSERT`, `UPDATE`, `DELETE` or `MERGE`, or a call of a `notesapp_` database function that is not in the read-only list of the stable functions. A write with a deadline cleanup, such as the `COMMIT` of a held export cursor, keeps its short deadline. A write outside a transaction commits inside its own statement, so a slow disk made the server end it after about 1 second and report `client_deadline` with the verb `select` or `insert`. Reads keep their deadline of about 1 second, and the server timeouts do not change. A slow write other than a `COMMIT` now writes the warning `database.write_slow` with the pool, the verb and the duration. ([PR 953](https://github.com/tidynotebook/tidynotebook/pull/953))
- The optional Sentry adapter now names each database span with its scrubbed statement, and sends no `db.query.text` or `db.statement` attribute. The Sentry project scrubbed those attributes to `[Filtered]`, so all statements had the same description, and Sentry reported a false "N+1 Query" again for `POST /api/workspaces/:workspaceId/changesets`. ([PR 953](https://github.com/tidynotebook/tidynotebook/pull/953))
- The optional Sentry adapter no longer loses a batch of logs when the Sentry ingest gives an error answer, such as 502. The Sentry SDK took each HTTP answer as a delivery, so the batch was lost with no retry and no client report. On 11 December, the three log records of one failed OAuth metadata request were lost in this way, although the error event and the metric of the same request arrived. Now an export that gets no answer, or gets 408 or a 5xx answer, gets one more attempt after 500 ms, in the same 5 second deadline. An export that Sentry still refuses counts as lost in the client report of the SDK, so the Sentry usage stats show the loss as `network_error`. The answers 413 and 429 keep the handling of the SDK. ([PR 954](https://github.com/tidynotebook/tidynotebook/pull/954))

## 0.38.10 - 2026-12-10

### Fixed

- The logs and spans that the optional Sentry adapter sends now keep the release attribute `sentry.release` as `core@` and the build commit. The scrubber replaced the 40-character commit as a possible secret, so Sentry showed `core@[redacted]` and a log search by release found nothing. Any other value of the attribute still goes through the normal scrubber. Error events kept their release before this change. ([PR 950](https://github.com/tidynotebook/tidynotebook/pull/950))

## 0.38.9 - 2026-12-10

### Fixed

- A task reminder no longer arrives two times on each device when two reminders of the task have the same time. A task with a due time gets the automatic reminder of the account, so a task with the automatic reminder at the due time and a reminder 0 minutes before it had two schedules, and each one sent its own push. The schedule now keeps one reminder for each time of a task occurrence: a reminder that already sent its alert first, then an absolute reminder. Migration 0080 (schema 81) computes again each task that has two open schedules at one time. A new task with a relative reminder at the automatic offset of the account also gets no automatic reminder. ([PR 946](https://github.com/tidynotebook/tidynotebook/pull/946))

## 0.38.8 - 2026-12-10

### Changed

- The log record `database.query_failed` and the Sentry metric `db.query.fault` now name the first keyword of the failed statement as `verb`, such as `select` or `commit`. An operator can now see whether a query or a commit passed its time limit. The record still holds no other SQL text. ([PR 943](https://github.com/tidynotebook/tidynotebook/pull/943))

### Fixed

- Sentry no longer reports a false "N+1 Query" for `POST /api/workspaces/:workspaceId/changesets`. Before, the server changed each SQL statement with a quoted literal to `select [removed]` before it sent the statement to Sentry. Different statements then had the same text, and Sentry counted them as one query that repeats. Now the server replaces only each quoted literal with `'?'`, so each statement keeps its own text and no value leaves the process. ([PR 943](https://github.com/tidynotebook/tidynotebook/pull/943))
- The server now waits up to 5 seconds for a database `COMMIT`. All other statements keep their deadline of about 1 second, and the server timeouts do not change. PostgreSQL cannot stop a `COMMIT` that waits for the disk, so a slow disk made the server close the connection and report `client_deadline` for a write that the database finished. A `COMMIT` that takes more than 1 second now writes the warning `database.commit_slow` with the pool, the verb and the duration. ([PR 944](https://github.com/tidynotebook/tidynotebook/pull/944))

## 0.38.7 - 2026-12-10

### Fixed

- A click on a task in the Tasks list selects the task again, and a double click opens its editor in the row. Enter and F2 still open the editor, and Edit in the task menu stays. On a touch screen, a tap selects the task and a double tap opens the editor with no on-screen keyboard. Since 0.38.0, a single click opened the editor. ([PR 940](https://github.com/tidynotebook/tidynotebook/pull/940))

## 0.38.6 - 2026-12-10

### Added

- The web app can send its errors to Sentry. The feature is off until the operator sets `NOTESAPP_SENTRY_WEB_DSN`. The browser sends each error report to the server through `POST /api/ingest`, and never connects to Sentry. The server removes the error message, the query and each identifier in the page path, adds the account identifier, the release and the environment, and sends the report to the DSN. Only a signed-in account can send a report. Do Not Track and Global Privacy Control do not stop the reports, because a report is not tracking. The Sentry SDK loads after the first screen, so the first-screen budget stays at 308,224 gzip bytes. `tools/upload-source-maps.mjs` uploads the hidden source maps of an image for an operator. ([PR 928](https://github.com/tidynotebook/tidynotebook/pull/928))
- The web app now sends the product events `search.performed`, `daily_note.opened`, `template.applied`, `settings.changed` and `ui.view_changed` to the first-party ingest endpoint. It sends them only when the account allows usage analytics, the Settings switch is on, and the browser does not send Do Not Track or Global Privacy Control. The events do not contain note text, titles or search text. The analytics client loads after the first screen, in a separate file. ([PR 933](https://github.com/tidynotebook/tidynotebook/pull/933))
- The server now sends the product analytics event `trial.ended` on each path that ends a trial, once for each trial. The new property `cause` tells the path: `expired` (the hourly trial sweep), `billing` (a hosted plan write), `operator` (an operator controls write or `pnpm account:promote`) or `administrator` (an administrator change, such as a promotion). `converted` is true only for a billing write that keeps the account active. The event names no operator or administrator. The analytics catalog version is now 2. Migration 0079 (schema 80) lets the sweep name the accounts whose trial it ended. ([PR 926](https://github.com/tidynotebook/tidynotebook/pull/926))
- The server now sends the product analytics event `assistant.connected` when a person gives a new assistant app access through the MCP authorization. The `provider` is `claude` or `chatgpt` only when the client identity or all of its redirect addresses belong to that provider, and `other` in all other cases. A repeat approval of the same app sends no event. ([PR 926](https://github.com/tidynotebook/tidynotebook/pull/926))
- The operator API has the operation `recordOperatorAnalyticsEvent`. A billing service sends a `subscription.*` event of the analytics catalog for one account. The server checks the event and the analytics choice of the account, and sends the event with the same pseudonym as the events of the server. A retry with the same key gets the same event id, so the analytics service removes the copy later. ([PR 925](https://github.com/tidynotebook/tidynotebook/pull/925))
- The guide has a new page, "Which version to run", which tells an operator which release to install and how often to upgrade. ([PR 929](https://github.com/tidynotebook/tidynotebook/pull/929))

### Changed

- The server errors and the browser error reports now use one Sentry error budget for the whole installation: at most 15 errors in one hour and 90 in one day. Every replica counts in the same budget, so more replicas do not send more errors. One account sends at most 10 browser reports in one day. Before, each server process sent at most 20 errors in one hour and 150 in one day. If the shared counter fails, each process counts alone with the same limits. ([PR 928](https://github.com/tidynotebook/tidynotebook/pull/928))
- The analytics event `checkout.opened` now has the source `billing` and the owner `billing`. The hosted billing service sends it through `recordOperatorAnalyticsEvent` when it opens a checkout. The web app never sent it, so no report changes. The properties stay `plan` and `interval`. Billing does not send the event when the checkout request has `DNT: 1` or `Sec-GPC: 1`. ([PR 937](https://github.com/tidynotebook/tidynotebook/pull/937))
- The first screen of Tasks now downloads about 1.4 KB less compressed JavaScript. The toast for a task change message, such as "Moved to Inbox.", now loads with the first message. The first-screen measurement of Tasks is 306,652 gzip bytes (was 308,086). The budget stays at 308,224. ([PR 936](https://github.com/tidynotebook/tidynotebook/pull/936))
- Each page of the web app now sends `X-Robots-Tag: noindex, nofollow`, so search engines keep the app out of their results. The server also serves `/robots.txt`, which keeps crawlers out of `/api/` and `/mcp`. Published links keep their own noindex rule. ([PR 934](https://github.com/tidynotebook/tidynotebook/pull/934))
- Each page of the guide now gives search engines and link previews a description of what the page holds, from the summary of the guide index and the introduction of the page. Before, each description named only the reader of the page. ([PR 927](https://github.com/tidynotebook/tidynotebook/pull/927))
- The README now leads with notes and tasks and shows short demos. ([PR 929](https://github.com/tidynotebook/tidynotebook/pull/929))

## 0.38.5 - 2026-12-10

### Added

- The command `server/dist/cli/analytics-pseudonym.js --account <account ID>` prints the analytics pseudonym of one account, so an operator can find the product events of that account. It reads the pseudonym key and does not open the database. ([PR 922](https://github.com/tidynotebook/tidynotebook/pull/922))

### Fixed

- Each product analytics event now names the build commit of the server as `app_version`, so a report can split events by release. The value is the same as the Sentry release. ([PR 921](https://github.com/tidynotebook/tidynotebook/pull/921))

## 0.38.4 - 2026-12-10

### Changed

- The first screen of the web app now downloads about 13.5 KB less compressed JavaScript. The build put the modules that every start loads into many small files, and each file was compressed alone. The build now puts these modules into one file for the application and one file for the libraries. The app loads the same code and shows the same screens. The first-screen budget of the build is now 308,224 gzip bytes (was 321,024). ([PR 918](https://github.com/tidynotebook/tidynotebook/pull/918))

## 0.38.3 - 2026-12-10

### Fixed

- A grey status label, such as a role in the members list, now has enough contrast in a raised card or a menu. Its grey text sat on the darker grey fill of the card at 4.37 to 1 in the light theme. The label now uses the text colour that the theme derives for that fill, at 4.5 to 1 or more in every theme. A design rule stops the same mix. ([PR 915](https://github.com/tidynotebook/tidynotebook/pull/915))

## 0.38.2 - 2026-12-09

### Fixed

- The "Show the password" row on the sign-in, sign-up, password reset, verification and invitation forms no longer adds 3 px of space under it. The checkbox label sat on the baseline of a text line, and the space under that line added to the gap. The label now sits at the top of its line, so the gap under the row is 12 px with a mouse and 24 px on a touch screen, as the spacing standard says. ([PR 912](https://github.com/tidynotebook/tidynotebook/pull/912))

## 0.38.1 - 2026-12-09

### Fixed

- The scheduled archive cleanup no longer skips the old import uploads of a workspace. Each sweep recorded its uploads at the same time, and a record could miss the workspace lock that the record before it still held. The cleanup then did not check that upload in that sweep. The sweep now records its uploads one at a time. ([PR 907](https://github.com/tidynotebook/tidynotebook/pull/907))

## 0.38.0 - 2026-12-09

### Added

- Add the shortcut Cmd or Ctrl + Shift + \\, a command palette entry and a header button at all widths to show or hide the task side panel. ([PR 903](https://github.com/tidynotebook/tidynotebook/pull/903))
- Add the primitives `ActionGroup` and `CheckboxStack` to `@notesapp/ui`, and lint rules in `pnpm lint` that refuse spacing off the 4 px scale, a positive outer margin on a component, a child margin in a gap container and two actions outside an action container. ([PR 902](https://github.com/tidynotebook/tidynotebook/pull/902))

### Changed

- A click on a task opens its editor in the row, and the task side panel no longer covers it. The panel shows only the repeat rule, the reminders and the source link. The panel stays open when the free width is wide, opens for one screen at a medium width, and is a half-height sheet on a phone. The row editor saves a picker change at once and text on blur or after a short pause, with no Save or Cancel. Repeat is set in the panel; typed repeat words in quick add still work. ([PR 903](https://github.com/tidynotebook/tidynotebook/pull/903))
- Remove the task details dialog on phones and the title and description fields of the task side panel. ([PR 903](https://github.com/tidynotebook/tidynotebook/pull/903))
- Put all spacing on one 4 px scale with proximity tiers: 4 px for a title and its description, 8 px for related items, 12 px between fields and 16 or 24 px between sections. Actions in a row stand 8 px apart in one group. Stacked checkboxes on a touch screen stand 24 px apart, so their touch targets do not overlap. Note list rows are 2 px shorter with a fine pointer. ([PR 902](https://github.com/tidynotebook/tidynotebook/pull/902))

## 0.37.0 - 2026-12-09

### Added

- Add the section **Usage analytics** to the **Profile** page of Settings, with the switch **Send usage analytics**. The section shows only when the server sends usage events. The switch writes the existing account preference `usageAnalytics`. The section states what an event does not contain, and that the server sends no usage events for a browser that sends Do Not Track or Global Privacy Control. ([PR 899](https://github.com/tidynotebook/tidynotebook/pull/899))
- Add the optional setting `NOTESAPP_ANALYTICS_ENVIRONMENT`, for example `staging`. The PostHog sink adds it to each event as the property `environment`, so one project can keep the events of two deployments apart. With the PostHog sink, a wrong value stops startup. Other sinks ignore it. ([PR 900](https://github.com/tidynotebook/tidynotebook/pull/900))

### Changed

- Update dependencies to their latest releases: pnpm 12.26.0 (also in the Dockerfile), vite 8.4.2, nodemailer 10.6.4, @sentry/node 11.24.0, @aws-sdk/client-s3 3.1186.0, prettier 3.10.2, oxlint 1.97.0 and others. ([PR 890](https://github.com/tidynotebook/tidynotebook/pull/890))

### Operator changes

- `NOTESAPP_ANALYTICS_ENVIRONMENT` is optional. An installation that does not set it sends the same events as before. `docker/compose.analytics-posthog.yaml` passes it. To roll back, remove the setting. ([PR 900](https://github.com/tidynotebook/tidynotebook/pull/900))

## 0.36.0 - 2026-12-09

### Added

- Add an optional Cloudflare Turnstile check to open sign-up. With `NOTESAPP_SIGNUP_TURNSTILE=on`, `NOTESAPP_TURNSTILE_SITE_KEY` and `NOTESAPP_TURNSTILE_SECRET_KEY` (or `NOTESAPP_TURNSTILE_SECRET_KEY_FILE`), the sign-up form shows the check, and the server refuses a sign-up without a valid token with `403 human_check_failed`. `getSetupStatus` states `turnstileSiteKey`, or null when the check is off. ([PR 893](https://github.com/tidynotebook/tidynotebook/pull/893))
- Add separate limits for sign-up, sign-in, password reset requests and the messages that a person with no session causes to one address. Each limit has a `_MAX` and a `_WINDOW_S` setting: `NOTESAPP_SIGNUP_RATE_LIMIT_*`, `NOTESAPP_SIGNIN_RATE_LIMIT_*`, `NOTESAPP_PASSWORD_RESET_RATE_LIMIT_*` and `NOTESAPP_ADDRESS_MAIL_LIMIT_*`. ([PR 894](https://github.com/tidynotebook/tidynotebook/pull/894))
- Add an optional sign-in limit for each account address, for all client addresses together, with `NOTESAPP_SIGNIN_ACCOUNT_RATE_LIMIT_MAX` and `NOTESAPP_SIGNIN_ACCOUNT_RATE_LIMIT_WINDOW_S`. Over the limit, sign-in answers `429 rate_limited`. ([PR 894](https://github.com/tidynotebook/tidynotebook/pull/894))
- Log the event `mail.budget_exhausted` when a mail budget stops a message, with the scope `address` or `signup_day`, and the event `edge.proof_refused` when the edge gate refuses a request, with the listener and the route template. The records never name an address, a proof or a secret. ([PR 896](https://github.com/tidynotebook/tidynotebook/pull/896))

### Changed

- Open sign-up makes no account for another spelling of the mailbox of an existing account. For Gmail, dots and a `+` tag do not change the mailbox. For Outlook, Hotmail, Live, MSN, iCloud, Fastmail and Proton, a `+` tag does not change the mailbox. The answer is the same as for every other address, and the existing account gets the current "an account already exists" message. Existing accounts do not change. ([PR 895](https://github.com/tidynotebook/tidynotebook/pull/895))
- Name the PostgreSQL image in `docker-compose.yml` by its major version tag and digest, `postgres:18@sha256:...`. The image is the same as before. The first `docker compose up` after the update creates the PostgreSQL container again, so the database stops for a short time. The data volume stays. ([PR 889](https://github.com/tidynotebook/tidynotebook/pull/889))
- Update Better Auth to 1.7.30. ([PR 888](https://github.com/tidynotebook/tidynotebook/pull/888))

### Operator changes

- The new settings are optional. An installation that does not set them keeps its current behavior: the Turnstile check and the account sign-in limit are off, the route limits use `NOTESAPP_RATE_LIMIT_MAX` in `NOTESAPP_RATE_LIMIT_WINDOW_S`, and the address mail limit is 3 messages an hour. To roll back, remove the settings. ([PR 893](https://github.com/tidynotebook/tidynotebook/pull/893)) ([PR 894](https://github.com/tidynotebook/tidynotebook/pull/894))
- The Turnstile check loads a script from `https://challenges.cloudflare.com` only when it is on. Add the served host names to the widget in the Cloudflare dashboard before you turn it on. ([PR 893](https://github.com/tidynotebook/tidynotebook/pull/893))

## 0.35.15 - 2026-12-08

### Added

- Add an optional edge gate for an installation behind a content delivery network. With `NOTESAPP_EDGE_PROOF_SECRETS`, the server refuses a request that does not carry the secret of the edge in the `x-edge-proof` header. Health and readiness checks still answer. Without the secret, the readiness check states only whether the server is ready. ([PR 860](https://github.com/tidynotebook/tidynotebook/pull/860))
- Add `NOTESAPP_OPERATOR_PORT`. When it is set, the operator API answers only on that second port, and the main port answers it as an unknown address. ([PR 860](https://github.com/tidynotebook/tidynotebook/pull/860))

### Fixed

- Export a workspace right after its first large import. When the database statistics did not yet hold the workspace, the export could take longer than its database limit and answer `503 storage_unavailable`. ([PR 882](https://github.com/tidynotebook/tidynotebook/pull/882))
- Keep published link pages, file history, snapshots and the sync feed fast for a workspace that the database statistics do not hold yet, for example right after a large import. ([PR 884](https://github.com/tidynotebook/tidynotebook/pull/884))

### Operator changes

- The new settings are off by default, so an installation that does not set them keeps its current behavior. To roll back, remove the settings. ([PR 860](https://github.com/tidynotebook/tidynotebook/pull/860))

## 0.35.14 - 2026-12-08

### Added

- Edit a task in the list: press **F2**, select **Edit** in its actions, or double-click it on a wide screen. Natural language input sets the deadline, priority, assignee and repeat rule, as for a new task. ([PR 854](https://github.com/tidynotebook/tidynotebook/pull/854))
- Close the task details beside the list with a click on an empty part of the list. ([PR 854](https://github.com/tidynotebook/tidynotebook/pull/854))
- Turn product analytics off for an account through the API with `usageAnalytics` in the account preferences. It is on by default. The preferences also state `usageAnalyticsPeriod`, the id of the current consent period. The Settings switch comes in a later release. The server sends usage events only when its operator turns analytics on, and a self-hosted installation keeps it off by default. ([PR 864](https://github.com/tidynotebook/tidynotebook/pull/864))
- Send client data to the server at `POST /api/ingest`, one typed batch for each request. The first kind is `analytics`. The server checks each event against the catalog, and stops every event of a request with Do Not Track or Global Privacy Control. ([PR 864](https://github.com/tidynotebook/tidynotebook/pull/864))
- Record usage events on the server when an installation turns product analytics on: sign-up, sign-in, the trial, daily activity of the web app, MCP and the API, assistant tool calls, and a table of operations such as a completed task. A note edit counts at most once for each note and hour. The events hold only fixed facts, such as a role or a count range, and never names, content or addresses. ([PR 865](https://github.com/tidynotebook/tidynotebook/pull/865))
- State the product analytics policy of the server in `getSetupStatus` as `analytics`, or null when analytics is off. The web app gets a client for usage events and for later client data: it sends batches to `POST /api/ingest`, sends the rest as a beacon when the page is hidden, and sends nothing when the account or the browser refuses. No page records events yet. ([PR 866](https://github.com/tidynotebook/tidynotebook/pull/866))
- Send errors, a share of the request traces, log records and metrics to Sentry when `NOTESAPP_SENTRY_DSN` is set. It is off by default. The server removes addresses, credentials, cookies, query strings and note text before it sends an item. Each pool reports its connection counts and checkout waits at an interval. See **Telemetry** in the operations guide. ([PR 870](https://github.com/tidynotebook/tidynotebook/pull/870))
- Print the invitation link with `--print-link` on the invite command, in place of a message, also when the installation has a mail transport. Use it for an account whose mailbox you cannot read. ([PR 871](https://github.com/tidynotebook/tidynotebook/pull/871))

### Changed

- Refuse a browser session that has not accepted the current terms and privacy notice with `403 consent_required`, except to read the account, accept, export, sign out, end sessions and access, open the billing portal or delete the account. API keys and connected apps that exist keep their access. A new key or app needs consent first. Until then, an OAuth authorization issues no code and opens the application, and the account cannot join or edit a live note. A new version of the documents stops an open live note at its next edit or state request, and the access of each open note is checked again at once. ([PR 877](https://github.com/tidynotebook/tidynotebook/pull/877))
- Give each server log record the context of its request or job, such as the request ID, the account ID and the job name. The message of a record is its event name. A failed database connection checkout now writes its cause in `database.checkout_failed`: a queue timeout, a connect timeout or a connect error. ([PR 869](https://github.com/tidynotebook/tidynotebook/pull/869))

### Fixed

- Answer a workspace delete or an account removal at once, also for a large workspace. The workspace, its invitations, its published links and the access of its members, API keys and connected apps end in the request. A background job then erases the rows in small batches within 24 hours. ([PR 867](https://github.com/tidynotebook/tidynotebook/pull/867))
- Refuse at sign-up an address that sign-in would refuse, and leave no half-made account when the password write fails. An address with no dot in its host, such as `x@localhost`, gets `400` from the contract for every address. ([PR 877](https://github.com/tidynotebook/tidynotebook/pull/877))
- Send the message of a sign-up after the answer, so a mail server that fails or is slow changes neither the status nor the time of the answer. Refuse a display name with the NUL character in the contract. Keep the link of a pending sign-up when its replacement fails. ([PR 877](https://github.com/tidynotebook/tidynotebook/pull/877))
- Check the expiry of a verification link again after the wait for the address lock. Never replace a consent to a newer version with an accept of an older one. Two first accepts at once both succeed, and each accept uses one database connection. Check the consent again before an OAuth approval that waited for its lock issues a code. ([PR 877](https://github.com/tidynotebook/tidynotebook/pull/877))
- Give the sign-up continuation cookie to every loopback host that the Host check accepts, also with a final dot, such as `localhost.`. ([PR 877](https://github.com/tidynotebook/tidynotebook/pull/877))
- Start a repeat rule on the date that is typed beside it, such as `today 20:15 every day`. Before, the date stayed in the task name. ([PR 854](https://github.com/tidynotebook/tidynotebook/pull/854))
- Keep a word with `'s`, such as `tomorrow's`, in the task name. ([PR 854](https://github.com/tidynotebook/tidynotebook/pull/854))
- Read `this Friday` as `Friday`. Before, `this` stayed in the task name. ([PR 854](https://github.com/tidynotebook/tidynotebook/pull/854))
- Keep a workspace delete and each erase batch fast in a workspace with many finished imports. ([PR 878](https://github.com/tidynotebook/tidynotebook/pull/878))

### Operator changes

- Apply migration `0076` to reach schema 77 before starting the new Core replicas. The migration adds the workspace erase queue and two indexes: `files_head_revision_idx` on `files (workspace_id, head_revision_id) WHERE head_revision_id IS NOT NULL`, and `tasks_assignee_idx` on `tasks (workspace_id, assignee_id) WHERE assignee_id IS NOT NULL`. A plain build blocks writes to these tables while it runs and counts against the migration statement timeout. On a large installation, build both indexes first with `CREATE INDEX CONCURRENTLY` and the same names and definitions. The migration keeps an existing valid index and stops with an error on an invalid one. A deleted workspace keeps its membership rows until the erase removes its tasks, but every access, seat and usage check treats it as gone from the request on. During the rollout, an older replica still answers a delete and queues the workspace, and a new replica erases it. Each replica runs the erase job each minute under a coordination lock. Each run emits `workspace.erasure.queue` with the queue size and age, also when the queue is empty (age 0) and when a queue read fails (the last state that the run read), as the metric `workspace_erasure_queue_age_seconds`. A workspace stays in the queue until its stored attachments, import uploads and multipart sessions are deleted too. `workspace.erasure.overdue` reports a queued workspace older than 24 hours. Alert on `workspace.erasure.overdue` and on a missing `workspace.erasure.queue` event. To roll back, redeploy the previous image and leave the database on schema 77. The previous image still queues a delete, but it does not erase the queue and does not emit the queue event, so the missing-event alert fires. Keep a rollback shorter than 24 hours, or erase the rows with the database owner role: run `select notesapp_erase_workspace_batch(next_workspace_id, 1000) from notesapp_workspace_erasure_queue() where next_workspace_id is not null` until it returns no row. The object cleanup jobs then delete the stored objects. The erase is complete when `select queued from notesapp_workspace_erasure_queue()` returns 0. ([PR 867](https://github.com/tidynotebook/tidynotebook/pull/867))
- Apply migration `0077` to reach schema 78 before starting the new Core replicas. It adds the `usage_analytics`, `usage_analytics_since` and `usage_analytics_period` columns to `account_preferences`, the consent functions, and `notesapp_admit_attempts`. Adding `usage_analytics_period` writes a new id to each row, so the table is rewritten. Product analytics stays off until you set `NOTESAPP_ANALYTICS`. The `log` sink writes events to the server log. The `posthog` sink is for the hosted service only: it needs `NOTESAPP_ANALYTICS_HOSTED=true` and a `NOTESAPP_ANALYTICS_HOSTED_ORIGIN` that the deployment serves. `NOTESAPP_INGEST_RATE_LIMIT_MAX` limits the ingest batches of one client address and of one account. See the configuration reference and the **Product analytics** guide. To roll back, redeploy the previous image and leave the database on schema 78. ([PR 864](https://github.com/tidynotebook/tidynotebook/pull/864))
- Apply migration `0078` to reach schema 79 before starting the new Core replicas. It adds the partial index `archive_import_uploads_workspace_open` on `archive_import_uploads (workspace_id, account_id, import_id) WHERE NOT closed`. On a large installation, build it first with `CREATE INDEX CONCURRENTLY` and the same name and definition. The migration keeps an existing valid index and stops with an error on an invalid one. To roll back, redeploy the previous image and leave the database on schema 79. `maintenance.completed` now comes only from the replica that took the job lock and ran the job, so a run that another replica holds is not counted twice. ([PR 878](https://github.com/tidynotebook/tidynotebook/pull/878))

## 0.35.13 - 2026-12-08

### Added

- Show a hint with **Add a channel** in the task details and beside **Automatic reminder** when a reminder has no notification channel that is on. The hint links to the guide, and you can close it. ([PR 862](https://github.com/tidynotebook/tidynotebook/pull/862))
- Say in the Notifications settings when the browser blocks notifications from the site. ([PR 862](https://github.com/tidynotebook/tidynotebook/pull/862))
- Choose what opens first in **Settings > General > Open first**: **Today in Tasks**, **Today's daily note** or **All notes**. The choice belongs to the account. The API accepts it as `startView` in the account preferences. ([PR 861](https://github.com/tidynotebook/tidynotebook/pull/861))
- Give each workspace a mark: one or two letters from its name on a colour from the theme. Owners and admins can set other letters, an emoji, or another colour in **Edit workspace**. The workspace switcher shows a search field when the account has six or more workspaces. ([PR 856](https://github.com/tidynotebook/tidynotebook/pull/856))
- List the product usage events, and the data that each event can hold, in the new **Product analytics** operator guide. Product analytics is off by default, and a self-hosted installation sends no usage data. ([PR 858](https://github.com/tidynotebook/tidynotebook/pull/858))

### Changed

- Show the source link of a task as a **Source** row in the task details, with the site name and an external link icon. Edit or remove the link with its edit button, or add one with **Add source link** in the task actions. ([PR 853](https://github.com/tidynotebook/tidynotebook/pull/853))
- Remove the item count beside the page title of task lists and **All notes**, and beside task section headings. ([PR 853](https://github.com/tidynotebook/tidynotebook/pull/853))
- Move **Time zone** from the Tasks settings to the new **General** page, next to **Open first**. ([PR 861](https://github.com/tidynotebook/tidynotebook/pull/861))
- Remove the **Open today's note when the app opens** switch from the Daily notes settings. **Open first** replaces it. An account that has not chosen a start view keeps the stored switch value of each workspace. ([PR 861](https://github.com/tidynotebook/tidynotebook/pull/861))
- A verification link that opens in a different browser than the sign-up asks for the password of the account. The browser of the sign-up then signs in with that password. ([PR 873](https://github.com/tidynotebook/tidynotebook/pull/873))
- After a verification link opens in a different browser, the first sign-in asks the person to accept the current terms and privacy notice. ([PR 873](https://github.com/tidynotebook/tidynotebook/pull/873))

### Fixed

- Tidy the **Add reminder** popover: the two modes have equal width, each choice shows the time the reminder fires, the Custom fields share one row, and the buttons are compact. ([PR 862](https://github.com/tidynotebook/tidynotebook/pull/862))
- Draw the edges of the sidebar and the side region with the line colour, so they stay visible on light themes such as Gruvbox. ([PR 853](https://github.com/tidynotebook/tidynotebook/pull/853))
- Pad the hover background of the task name and description in the task details. ([PR 853](https://github.com/tidynotebook/tidynotebook/pull/853))
- Close the docked task details with **Escape**. ([PR 853](https://github.com/tidynotebook/tidynotebook/pull/853))

### Operator changes

- Apply migration `0074` to reach schema 75 before starting the new Core replicas. The migration adds two nullable columns to `workspaces` and changes no existing row. Core v0.35.12 can continue to serve on schema 75 during the rollout. To roll back, redeploy the v0.35.12 image and leave the database on schema 75. ([PR 856](https://github.com/tidynotebook/tidynotebook/pull/856))
- Apply migration `0075` to reach schema 76 before starting the new Core replicas. The migration adds a nullable `start_view` column to `account_preferences`. The previous Core can continue to serve on schema 76 during the rollout and leaves the column unchanged. To roll back, redeploy the previous image and leave the database on schema 76. ([PR 861](https://github.com/tidynotebook/tidynotebook/pull/861))
- Do not run this version beside an older one for the verification step. An older server does not ask for the password, and an older page cannot show the new password step. Update every server, then reload open sign-up pages. ([PR 873](https://github.com/tidynotebook/tidynotebook/pull/873))
- An installation that serves a host name over plain HTTP always asks for the password at a verification link. Serve it over HTTPS to let the browser of the sign-up continue without the password step. A loopback address such as `localhost` keeps the direct step. ([PR 873](https://github.com/tidynotebook/tidynotebook/pull/873))
- Each serving replica can now open up to 44 PostgreSQL connections, 2 more than before. Make sure that `max_connections` of the database allows this for every replica. ([PR 873](https://github.com/tidynotebook/tidynotebook/pull/873))

## 0.35.12 - 2026-12-08

### Changed

- Show one heading for each section in Settings > **API keys and apps**. **Create API key** is on the **API keys** heading. ([PR 855](https://github.com/tidynotebook/tidynotebook/pull/855))
- Remove the **From template** button from **All notes**, and the **New note from template** button and menu item from the sidebar. To reuse a template, open a note and use **Insert from template** in the command palette. ([PR 855](https://github.com/tidynotebook/tidynotebook/pull/855))
- Add a search field to **Keyboard shortcuts**. It finds a shortcut by its action or its keys. The list now also shows the keys of the sidebar tree, such as **F2** to rename. ([PR 855](https://github.com/tidynotebook/tidynotebook/pull/855))
- Use one smaller gap between the title, text and buttons of a dialog. ([PR 855](https://github.com/tidynotebook/tidynotebook/pull/855))

### Fixed

- Make **Empty Trash** take time in proportion to the deleted notes, not to the size of the workspace. A large workspace no longer gets "The server had a problem" when the trash is emptied. ([PR 859](https://github.com/tidynotebook/tidynotebook/pull/859))
- Give **Empty Trash** and workspace delete the longer database time limit of a save, so a slow call finishes and does not fail with "The server had a problem". ([PR 857](https://github.com/tidynotebook/tidynotebook/pull/857))

### Operator changes

- Apply migration `0073` to reach schema 74 before starting the new Core replicas. Core v0.35.11 can continue to serve on schema 74 during the rollout. To roll back, redeploy the v0.35.11 image and leave the database on schema 74. ([PR 859](https://github.com/tidynotebook/tidynotebook/pull/859))
- Migration `0073` adds four indexes, on `revisions`, `contents`, `search_index` and `note_links`. A plain build blocks writes to these tables while it runs and counts against the migration statement timeout. On a large installation, build the indexes first with `CREATE INDEX CONCURRENTLY` and the same names. Before the rollout, check that each one is valid in `pg_index.indisvalid`, because the migration keeps an existing index, even an invalid one. ([PR 859](https://github.com/tidynotebook/tidynotebook/pull/859))

## 0.35.11 - 2026-12-07

### Fixed

- Keep **Retry cancellation** available until the server confirms it removed the upload parts. If the session expired, prompt the user to sign in before retrying. ([PR 849](https://github.com/tidynotebook/tidynotebook/pull/849))
- Recover unfinished S3 uploads whose markers are missing. When a workspace is deleted, the cleanup also finds uploads from former members. ([PR 849](https://github.com/tidynotebook/tidynotebook/pull/849))
- Move each file-store archive to a private path before deletion. Cleanup can safely retry after an interrupted delete. ([PR 849](https://github.com/tidynotebook/tidynotebook/pull/849))
- Release the export reservation before the browser receives the complete ZIP, so the next export can start as soon as the download finishes. ([PR 849](https://github.com/tidynotebook/tidynotebook/pull/849))

### Operator changes

- Apply migration `0072` to reach schema 73 before starting the new Core replicas. Core v0.35.10 can continue to serve on schema 73 during the rollout. To roll back, redeploy the v0.35.10 image and leave the database on schema 73. ([PR 849](https://github.com/tidynotebook/tidynotebook/pull/849))
- Grant the Core S3 credentials `s3:ListBucketMultipartUploads` on the configured bucket. The readiness check reports when this permission is missing. ([PR 849](https://github.com/tidynotebook/tidynotebook/pull/849))

## 0.35.10 - 2026-12-07

### Fixed

- Reserve an archive job before export reads begin. Keep the reservation until PostgreSQL stops an interrupted export. ([PR 846](https://github.com/tidynotebook/tidynotebook/pull/846))
- Protect an import in progress when another import starts or a cancel request arrives. After a temporary storage failure, resume the ZIP upload from the first part for which the browser received no confirmation. ([PR 846](https://github.com/tidynotebook/tidynotebook/pull/846))
- Queue cleanup when an import is cancelled, fails permanently, or loses its workspace. Try to reclaim storage from due cleanup entries before refusing a new import for lack of disk space. ([PR 846](https://github.com/tidynotebook/tidynotebook/pull/846))

### Operator changes

- Core requires schema 72. Apply migration `0071` before switching traffic. Roll out the new Core with `NOTESAPP_ARCHIVE_INACTIVITY_CLEANUP=off`, the default. The new replicas still process uploads that users cancel and uploads in deleted workspaces. After all serving replicas run the new Core, set `NOTESAPP_ARCHIVE_INACTIVITY_CLEANUP=on` in a second rollout to reclaim inactive uploads. ([PR 846](https://github.com/tidynotebook/tidynotebook/pull/846))
- During a rolling upgrade from v0.35.9, an old replica can remove an unfinished archive upload when its upload record in storage is 24 hours old, even if it received a part recently. Starting an import on an old replica can also delete the ZIP that a new replica is using to complete an import for the same account. These risks end when the last v0.35.9 replica stops. Finish replacing these replicas promptly. ([PR 846](https://github.com/tidynotebook/tidynotebook/pull/846))

## 0.35.9 - 2026-12-07

### Fixed

- Stop archive transfers if the server loses their reservation. Resume an interrupted import from its last saved batch when the client retries with the same upload. Return the saved result if the import already finished. ([PR 842](https://github.com/tidynotebook/tidynotebook/pull/842))

### Operator changes

- Core requires schema 71. Apply migration `0070` before switching traffic. For a multi-replica upgrade, set `NOTESAPP_ARCHIVE_INTAKE_V2=off` on the new replicas. After all replicas run v0.35.9, set `NOTESAPP_ARCHIVE_INTAKE_V2=on`. ([PR 842](https://github.com/tidynotebook/tidynotebook/pull/842))

## 0.35.8 - 2026-12-06

### Fixed

- Resume sign-in, sync, and other database requests faster after a PostgreSQL restart. Return a retryable HTTP 503 response when a database outage prevents a request from finishing. ([PR 840](https://github.com/tidynotebook/tidynotebook/pull/840))
- Keep a sent sign-up verification link valid if the browser cannot continue setup. If the account is verified but the browser cannot start a session, the user can sign in. ([PR 840](https://github.com/tidynotebook/tidynotebook/pull/840))
- Stop a workspace ZIP download if the database connection drops during the download. Give a retry response if another export is preparing the task data for the same workspace. ([PR 840](https://github.com/tidynotebook/tidynotebook/pull/840))
- Recheck access to a private attachment after its stream opens. Return HTTP 404 if the member lost access while the stream was opening. ([PR 840](https://github.com/tidynotebook/tidynotebook/pull/840))

### Operator changes

- Use a separate database connection for readiness. Core requires schema version 70 and may open up to 42 PostgreSQL connections per serving replica. ([PR 840](https://github.com/tidynotebook/tidynotebook/pull/840))
- Use the migration lock connection for the whole migration. Read candidate notes in batches and release the workspace write lock after each note, so users can keep saving during a rolling upgrade. ([PR 840](https://github.com/tidynotebook/tidynotebook/pull/840))

## 0.35.7 - 2026-12-06

### Fixed

- Keep long words, math, and code inside the reading area of published notes on small screens. ([PR 832](https://github.com/tidynotebook/tidynotebook/pull/832))
- Return HTTP 404 for unknown paths under `/health/`. ([PR 834](https://github.com/tidynotebook/tidynotebook/pull/834))
- Keep the plan setup status visible while setup runs or the user retries. ([PR 835](https://github.com/tidynotebook/tidynotebook/pull/835))
- Advertise the Tidy Notebook icon in MCP server metadata. ([PR 836](https://github.com/tidynotebook/tidynotebook/pull/836))
- Report a single missing receipt for a current reminder on a subscription with proven receipt support. Keep late receipts in the health report for one hour after arrival. ([PR 837](https://github.com/tidynotebook/tidynotebook/pull/837))

### Operator changes

- Apply migration `0069` before switching traffic. Check `/health/reminders` and confirm that a due reminder returns a browser receipt on staging. ([PR 837](https://github.com/tidynotebook/tidynotebook/pull/837))

## 0.35.6 - 2026-12-06

### Fixed

- Keep the editor toolbar button in view when it receives keyboard focus on a phone or tablet. Align the tablet sidebar and fit the toolbar to the editor width. ([PR 830](https://github.com/tidynotebook/tidynotebook/pull/830))

### Operator changes

- The operator API reports the hosted writer fence protocol, state, and serving replica and build. Confirm each serving replica against the deployment inventory before enabling the writer fence. Run migration `0068` before switching traffic. ([PR 831](https://github.com/tidynotebook/tidynotebook/pull/831))

## 0.35.5 - 2026-12-06

### Fixed

- Reject hosted plan writes from a former billing worker after its successor claims the current writer epoch. ([PR 826](https://github.com/tidynotebook/tidynotebook/pull/826))

### Operator changes

- Run migration `0067` before switching traffic. Before the first writer claim, wait until every Core replica that serves Billing traffic runs v0.35.5 or later. Core v0.35.4 returns HTTP 400 for writes that include `writerEpoch`. While the fence is active, each hosted plan write must name the current epoch. Before you start an older writer, use the [writer rollback procedure](https://github.com/tidynotebook/tidynotebook/blob/main/docs/guide/upgrade.md#roll-back-a-hosted-plan-writer). ([PR 826](https://github.com/tidynotebook/tidynotebook/pull/826))

## 0.35.4 - 2026-12-06

### Fixed

- Keep scheduled reminders in the database. After a worker stops, another worker can send reminders that came due within the last 12 hours. A temporary provider error delays the next attempt. ([PR 821](https://github.com/tidynotebook/tidynotebook/pull/821))
- Track browser display receipts separately from Web Push acceptance. If a browser that previously sent a receipt misses one, the server can resend once. The browser replaces a duplicate alert quietly and sends the receipt again. ([PR 821](https://github.com/tidynotebook/tidynotebook/pull/821))

### Operator changes

- Apply database migration `0066` before switching traffic to v0.35.4. The migration keeps the older worker entry points available during the rollout. ([PR 821](https://github.com/tidynotebook/tidynotebook/pull/821))
- Deploy to staging first. Check `/health/reminders`, a browser receipt, and a resend before deploying to production. Keep the reminder monitor paused until v0.35.4 is live and the production probe passes. ([PR 821](https://github.com/tidynotebook/tidynotebook/pull/821))

## 0.35.3 - 2026-12-06

### Changed

- The MCP `publish_note` tool refuses requests that include the old `password` input. It returns an error before it creates a link. Create password-protected links in the Tidy Notebook app. ([PR 819](https://github.com/tidynotebook/tidynotebook/pull/819))

### Fixed

- Describe the inputs, outcomes, and effects of each MCP tool. Include a title in the tool annotations and mark tool calls that can affect published notes or external reminders. ([PR 819](https://github.com/tidynotebook/tidynotebook/pull/819))
- Explain when the workspace plan does not allow new published links. ([PR 819](https://github.com/tidynotebook/tidynotebook/pull/819))

## 0.35.2 - 2026-12-05

### Fixed

- Let hosted billing confirm which plan write applied the current controls after a lost response. A display refresh preserves the receipt. ([PR 820](https://github.com/tidynotebook/tidynotebook/pull/820))

### Operator changes

- Run database migration `0065` before switching traffic. The operator API returns the receipt in an optional response header. Locks from before the migration have no receipt. ([PR 820](https://github.com/tidynotebook/tidynotebook/pull/820))

## 0.35.1 - 2026-12-05

### Fixed

- Show hosted administrators their managed access, limits and usage in **Settings > Plan and billing**. Billing actions remain available to eligible members. ([PR 815](https://github.com/tidynotebook/tidynotebook/pull/815))
- Keep checklist spacing and alignment consistent when you edit notes and open published notes. ([PR 814](https://github.com/tidynotebook/tidynotebook/pull/814))
- Let connected apps read tool results that include extra fields. ([PR 812](https://github.com/tidynotebook/tidynotebook/pull/812))

## 0.35.0 - 2026-12-05

### Added

- Connected apps can publish and unpublish notes and manage share links through MCP. Invitations remain in the Tidy Notebook app. ([PR 809](https://github.com/tidynotebook/tidynotebook/pull/809))

### Changed

- New connected apps receive read and write access by default when they request no specific scopes. People still approve the connection. ([PR 808](https://github.com/tidynotebook/tidynotebook/pull/808))

### Fixed

- Request immediate Web Push delivery at every task priority. Pushover respects quiet hours, and a diagnostics write failure leaves an accepted reminder recorded as sent. ([PR 807](https://github.com/tidynotebook/tidynotebook/pull/807))
- Keep existing MCP connections and account-wide search cursors working across upgrades. Clients that cached the `list_workspaces` schema before v0.26.0 must refresh their tool list once. ([PR 811](https://github.com/tidynotebook/tidynotebook/pull/811))

### Operator changes

- Run database migration `0064` before switching traffic. It adds reminder delivery diagnostics with seven days of retention. ([PR 807](https://github.com/tidynotebook/tidynotebook/pull/807))
- CI checks MCP tool schemas and access scopes against the latest stable release. ([PR 811](https://github.com/tidynotebook/tidynotebook/pull/811))

## 0.34.0 - 2026-12-05

### Added

- Hosted accounts can view their plan, billing status, and usage in **Settings > Plan and billing** when the operator enables the display. The account menu shows the current plan, and upgrade actions appear where the plan limits a feature. ([PR 804](https://github.com/tidynotebook/tidynotebook/pull/804))

### Fixed

- Show the task deadline date in reminder messages for tasks with a deadline. ([PR 803](https://github.com/tidynotebook/tidynotebook/pull/803))

### Operator changes

- Run database migrations `0062` and `0063` before switching traffic. The hosted plan display defaults to off. ([PR 803](https://github.com/tidynotebook/tidynotebook/pull/803), [PR 804](https://github.com/tidynotebook/tidynotebook/pull/804))

## 0.33.1 - 2026-12-05

### Added

- Add the account controls that the hosted Free plan needs. Self-hosted installations keep their current limits. ([PR 794](https://github.com/tidynotebook/tidynotebook/pull/794), [PR 795](https://github.com/tidynotebook/tidynotebook/pull/795))
- Keep exports available above hosted plan limits and let users download edits that a storage limit refused. ([PR 798](https://github.com/tidynotebook/tidynotebook/pull/798))
- Ship the Claude and OpenAI connectors from one source package and give MCP tools clearer titles. ([PR 796](https://github.com/tidynotebook/tidynotebook/pull/796), [PR 797](https://github.com/tidynotebook/tidynotebook/pull/797))

### Operator changes

- Run migrations `0058` through `0061` before switching traffic. The hosted operator can disable trial expiry and scheduled account removal. ([PR 799](https://github.com/tidynotebook/tidynotebook/pull/799))

## 0.33.0 - 2026-12-05

The image build failed. This version was not published.

## 0.32.0 - 2026-12-05

### Added

- Send task reminders through Bark, Discord, Gotify, Microsoft Teams Workflows, Pushover, Slack, Telegram, and HTTPS webhooks. Choose and test a service in **Settings > Notifications**. Webhook signing is optional. ([PR 791](https://github.com/tidynotebook/tidynotebook/pull/791), [PR 792](https://github.com/tidynotebook/tidynotebook/pull/792))

### Changed

- Manage existing ntfy channels in the same form as the new services. Saved ntfy settings and browser push subscriptions continue to work. ([PR 791](https://github.com/tidynotebook/tidynotebook/pull/791))
- The reminder worker removes expired deliveries. A service that comes back online can send only reminders scheduled in the last 12 hours. ([PR 791](https://github.com/tidynotebook/tidynotebook/pull/791))

### Operator changes

- Run database migrations `0056` and `0057` before switching traffic. Migration `0056` lets old and new workers share the database during an upgrade. Migration `0057` gives each delivery a stable ID for signed webhook retries. ([PR 791](https://github.com/tidynotebook/tidynotebook/pull/791), [PR 792](https://github.com/tidynotebook/tidynotebook/pull/792))
- The install and upgrade guides record the previous v0.31.4 release and its image digest. ([PR 790](https://github.com/tidynotebook/tidynotebook/pull/790))

## 0.31.4 - 2026-12-04

### Added

- Use **Close this notice** to dismiss messages such as task completion or a note moved to Trash. On a task completion notice, the close button is next to **Undo**. Closing the notice keeps the task in **Completed**. ([PR 789](https://github.com/tidynotebook/tidynotebook/pull/789))

### Changed

- Use the name Tidy Notebook in the app, emails, documentation, and ChatGPT plugin. ([PR 784](https://github.com/tidynotebook/tidynotebook/pull/784))
- Give account and workspace emails a new layout, with the same information in HTML and plain text. ([PR 787](https://github.com/tidynotebook/tidynotebook/pull/787))

### Fixed

- Share overlapping S3 readiness checks on each server instance. This prevents false failures while keeping HTTP 503 when storage is unavailable. ([PR 786](https://github.com/tidynotebook/tidynotebook/pull/786))

### Operator changes

- This release has no database migrations. The install and upgrade guides now record the previous v0.31.3 release and its image digest. ([PR 785](https://github.com/tidynotebook/tidynotebook/pull/785))

## 0.31.3 - 2026-12-04

### Fixed

- Long task titles, descriptions, and source names stay within the task list on desktop and phone screens. ([PR 782](https://github.com/tidynotebook/tidynotebook/pull/782))

### Operator changes

- The smaller container image links to the application source and exact upstream source versions. The release workflow publishes both CPU architectures by digest. This release has no database migrations. ([PR 775](https://github.com/tidynotebook/tidynotebook/pull/775), [PR 781](https://github.com/tidynotebook/tidynotebook/pull/781))

## 0.31.2 - 2026-12-04

### Added

- A completed task stays checked for a short time before it leaves the list. Select **Undo** to bring it back, even when you are offline. Reopening a task keeps edits you saved after completion, including a new deadline. ([PR 759](https://github.com/tidynotebook/tidynotebook/pull/759), [PR 771](https://github.com/tidynotebook/tidynotebook/pull/771))
- Connected assistants can search and filter tasks, manage reminders, work on several tasks or notes in one call, and restore items from Trash. They can also read workspace changes, work with note sections and templates, follow private links, and list attachments. ([PR 760](https://github.com/tidynotebook/tidynotebook/pull/760), [PR 761](https://github.com/tidynotebook/tidynotebook/pull/761), [PR 762](https://github.com/tidynotebook/tidynotebook/pull/762), [PR 763](https://github.com/tidynotebook/tidynotebook/pull/763), [PR 766](https://github.com/tidynotebook/tidynotebook/pull/766), [PR 767](https://github.com/tidynotebook/tidynotebook/pull/767), [PR 768](https://github.com/tidynotebook/tidynotebook/pull/768), [PR 769](https://github.com/tidynotebook/tidynotebook/pull/769))

### Changed

- Short labels appear when you hover over controls such as **Sort tasks**. Settings rows line up their labels and controls. ([PR 764](https://github.com/tidynotebook/tidynotebook/pull/764), [PR 765](https://github.com/tidynotebook/tidynotebook/pull/765))

### Fixed

- The task sort button lines up with the other controls, and its tooltip closes when you open the menu. Copied notes keep their relative links working, including paths with an ampersand. ([PR 758](https://github.com/tidynotebook/tidynotebook/pull/758), [PR 770](https://github.com/tidynotebook/tidynotebook/pull/770))

### Operator changes

- This release has no database migrations.

## 0.31.1 - 2026-12-04

### Changed

- On phones, the Notes drawer fills the screen. Note and folder names can use two lines. Menus, Settings, and shared pages fit small screens better. ([PR 748](https://github.com/tidynotebook/tidynotebook/pull/748), [PR 749](https://github.com/tidynotebook/tidynotebook/pull/749), [PR 752](https://github.com/tidynotebook/tidynotebook/pull/752))
- Focus rings appear when you use the keyboard to move between controls. ([PR 750](https://github.com/tidynotebook/tidynotebook/pull/750))
- The **Add task** form puts the task name first and keeps options such as deadline, repeat, and priority on one line that you can scroll. ([PR 747](https://github.com/tidynotebook/tidynotebook/pull/747))

### Fixed

- Keep keyboard focus when you load older completed tasks. The screen reader announces how many tasks loaded. Use the arrow keys in the reminder and repeat options. The repeat picker shows saved custom settings, including the end date. ([PR 752](https://github.com/tidynotebook/tidynotebook/pull/752), [PR 753](https://github.com/tidynotebook/tidynotebook/pull/753))

### Security

- Update DOMPurify to 3.5.1 for a security fix. ([PR 742](https://github.com/tidynotebook/tidynotebook/pull/742))

### Operator changes

- Update React Router to 8.5.3. This release has no database migrations. ([PR 751](https://github.com/tidynotebook/tidynotebook/pull/751))

## 0.31.0 - 2026-12-04

### Added

- Print the open note or save it as a PDF, with your latest edits. Use **Copy as Markdown** to copy the text in the editor. ([PR 704](https://github.com/tidynotebook/tidynotebook/pull/704), [PR 707](https://github.com/tidynotebook/tidynotebook/pull/707))
- Copy a private link to a heading and count the words in selected text. History shows which version you restored. ([PR 697](https://github.com/tidynotebook/tidynotebook/pull/697), [PR 708](https://github.com/tidynotebook/tidynotebook/pull/708), [PR 709](https://github.com/tidynotebook/tidynotebook/pull/709))
- Find tasks by their name or description in Search. It uses the tasks saved on this device in the current workspace and works offline. ([PR 717](https://github.com/tidynotebook/tidynotebook/pull/717))
- Open the original note or folder from **Published links**. Start your first note from **Today**. ([PR 698](https://github.com/tidynotebook/tidynotebook/pull/698), [PR 719](https://github.com/tidynotebook/tidynotebook/pull/719))
- Connected assistants can open and append to daily notes, read or replace a Markdown section, update a table row, and read back the saved text. They can also restore notes from Trash or History and page through all backlinks. The HTTP API can look up a note by its exact path, return only the text of a revision, and page through backlinks. ([PR 692](https://github.com/tidynotebook/tidynotebook/pull/692), [PR 699](https://github.com/tidynotebook/tidynotebook/pull/699), [PR 700](https://github.com/tidynotebook/tidynotebook/pull/700), [PR 701](https://github.com/tidynotebook/tidynotebook/pull/701))

### Changed

- Open the app and switch notes faster. Search can show server results while the device searches. Backlinks and large task lists have less work to do when the view changes. ([PR 681](https://github.com/tidynotebook/tidynotebook/pull/681), [PR 682](https://github.com/tidynotebook/tidynotebook/pull/682), [PR 685](https://github.com/tidynotebook/tidynotebook/pull/685), [PR 694](https://github.com/tidynotebook/tidynotebook/pull/694), [PR 695](https://github.com/tidynotebook/tidynotebook/pull/695), [PR 696](https://github.com/tidynotebook/tidynotebook/pull/696), [PR 726](https://github.com/tidynotebook/tidynotebook/pull/726), [PR 727](https://github.com/tidynotebook/tidynotebook/pull/727), [PR 728](https://github.com/tidynotebook/tidynotebook/pull/728), [PR 730](https://github.com/tidynotebook/tidynotebook/pull/730))
- See task completion as soon as you select the check box. See where a task goes when you reopen it or move it to **Today**. Task entry has clearer focus and deadline labels. ([PR 691](https://github.com/tidynotebook/tidynotebook/pull/691), [PR 716](https://github.com/tidynotebook/tidynotebook/pull/716), [PR 731](https://github.com/tidynotebook/tidynotebook/pull/731))
- Find related actions together in the note menu. The menu fits on small screens, the editor toolbar shows when more buttons are off screen, and backlinks show the folder below the note name. ([PR 734](https://github.com/tidynotebook/tidynotebook/pull/734), [PR 735](https://github.com/tidynotebook/tidynotebook/pull/735), [PR 736](https://github.com/tidynotebook/tidynotebook/pull/736))
- Follow clearer steps to write your first note, send your first API request, and work with dates and note edits in connected apps. Large API reads use Zstandard compression when the client requests it. ([PR 715](https://github.com/tidynotebook/tidynotebook/pull/715), [PR 723](https://github.com/tidynotebook/tidynotebook/pull/723), [PR 724](https://github.com/tidynotebook/tidynotebook/pull/724))

### Fixed

- Complete a task, open it, or use its menu on the first click while the empty **Add task** form is open. Text you already entered stays in the form. ([PR 738](https://github.com/tidynotebook/tidynotebook/pull/738))
- Keep keyboard focus inside the open dialog and return it after you close Settings, including while Settings is loading. Move focus to invalid fields after you submit a form. Keep the rejected password field marked. ([PR 703](https://github.com/tidynotebook/tidynotebook/pull/703), [PR 718](https://github.com/tidynotebook/tidynotebook/pull/718), [PR 722](https://github.com/tidynotebook/tidynotebook/pull/722), [PR 733](https://github.com/tidynotebook/tidynotebook/pull/733), [PR 737](https://github.com/tidynotebook/tidynotebook/pull/737))
- Make text and control states easier to see in menus and lists, including in forced colors. Keep tooltips from blocking clicks and make Search easier to edit and close with the keyboard. ([PR 684](https://github.com/tidynotebook/tidynotebook/pull/684), [PR 687](https://github.com/tidynotebook/tidynotebook/pull/687), [PR 689](https://github.com/tidynotebook/tidynotebook/pull/689), [PR 706](https://github.com/tidynotebook/tidynotebook/pull/706), [PR 712](https://github.com/tidynotebook/tidynotebook/pull/712), [PR 720](https://github.com/tidynotebook/tidynotebook/pull/720), [PR 721](https://github.com/tidynotebook/tidynotebook/pull/721))
- Keep deeply nested names readable and sidebar rows steady when you open a note. Restore focus when you close an image. Let the navigation drawer finish closing and give tablet users a way to close the side panel. ([PR 688](https://github.com/tidynotebook/tidynotebook/pull/688), [PR 693](https://github.com/tidynotebook/tidynotebook/pull/693), [PR 702](https://github.com/tidynotebook/tidynotebook/pull/702), [PR 705](https://github.com/tidynotebook/tidynotebook/pull/705), [PR 711](https://github.com/tidynotebook/tidynotebook/pull/711))
- Keep table scroll controls outside the note text and show the column you select with the keyboard. Reuse editor styles to limit memory use during long sessions. ([PR 690](https://github.com/tidynotebook/tidynotebook/pull/690), [PR 725](https://github.com/tidynotebook/tidynotebook/pull/725), [PR 729](https://github.com/tidynotebook/tidynotebook/pull/729))
- Return a temporary error (HTTP 503) when storage is unavailable. Wait for the first consent request to finish when a connected app sends another at the same time. ([PR 713](https://github.com/tidynotebook/tidynotebook/pull/713), [PR 714](https://github.com/tidynotebook/tidynotebook/pull/714))

### Operator changes

- This release has no PostgreSQL migrations or IndexedDB schema upgrades. It adds checks for draft recovery when local and server saves overlap and for the documentation search index. ([PR 710](https://github.com/tidynotebook/tidynotebook/pull/710), [PR 732](https://github.com/tidynotebook/tidynotebook/pull/732))
- The v0.30.1 update already included the fix for edit conflicts after an older browser sends a queued reorder. Its install guides record that version and image digest. ([PR 683](https://github.com/tidynotebook/tidynotebook/pull/683), [PR 686](https://github.com/tidynotebook/tidynotebook/pull/686))

## 0.30.1 - 2026-12-04

### Fixed

- Preserve edit conflicts when a v0.29.0 browser sends a queued task reorder. The server advances the task revision without moving the task so a later queued edit can detect changes from another device.

## 0.30.0 - 2026-12-04

### Added

- Sort open task lists by deadline, priority, date added, or title. Reverse the order from the sort menu. Your account saves the choice for each list. ([PR 671](https://github.com/tidynotebook/tidynotebook/pull/671))

### Changed

- Use the same task actions in lists and task details. Remove manual task reordering from the app. ([PR 671](https://github.com/tidynotebook/tidynotebook/pull/671))
- **Breaking API change.** Remove `reorder` from the HTTP `updateTask` and MCP `update_task` command lists. The HTTP server accepts the deprecated v0.29.0 request without moving the task so older browsers can clear their queues and send later edits. Existing positions still set the default order. ([PR 671](https://github.com/tidynotebook/tidynotebook/pull/671), [PR 679](https://github.com/tidynotebook/tidynotebook/pull/679))

### Fixed

- Keep confirmed task changes visible while sync catches up. Notify other tabs when the queue clears. ([PR 670](https://github.com/tidynotebook/tidynotebook/pull/670), [PR 671](https://github.com/tidynotebook/tidynotebook/pull/671))
- Keep focus in the task list after moving a task to Trash. After you complete an open task, select the next task in the list, including one from another workspace. Improve the Tasks sidebar count display. ([PR 668](https://github.com/tidynotebook/tidynotebook/pull/668), [PR 678](https://github.com/tidynotebook/tidynotebook/pull/678), [PR 676](https://github.com/tidynotebook/tidynotebook/pull/676))
- Start live editing after a new note exists on the server. Restore bullet spacing in notes and horizontal scrolling in the phone formatting toolbar. ([PR 661](https://github.com/tidynotebook/tidynotebook/pull/661), [PR 664](https://github.com/tidynotebook/tidynotebook/pull/664), [PR 665](https://github.com/tidynotebook/tidynotebook/pull/665))
- Fit the labels on the connected app consent buttons. Stop server startup if it cannot save the configured OAuth policy. ([PR 663](https://github.com/tidynotebook/tidynotebook/pull/663), [PR 672](https://github.com/tidynotebook/tidynotebook/pull/672))

### Operator changes

- Make and verify a backup before you upgrade. The application container applies migration `0055_task_list_sorts.sql` at startup. The migration adds account sort preferences and adds task creation dates to the sync feed for open tasks, tasks in Trash, and tasks with a completion in the last 90 days. It takes workspace write locks while it adds the sync records. ([PR 671](https://github.com/tidynotebook/tidynotebook/pull/671))
- Use the verified Sharp prebuilt binaries in core images. Linux amd64 hosts need SSE4.2. For a custom libvips mount, see `/app/licenses/SOURCE.txt` in the image for the new path. ([PR 660](https://github.com/tidynotebook/tidynotebook/pull/660))
- Update Node.js to 26.14.0, pnpm to 12.25.1, and the runtime, build, and test dependencies. Compose updates PostgreSQL within version 18 and Caddy within version 2. CI skips redundant runs on same-repository PR events. The retired UI audit is removed. ([PR 669](https://github.com/tidynotebook/tidynotebook/pull/669), [PR 672](https://github.com/tidynotebook/tidynotebook/pull/672), [PR 675](https://github.com/tidynotebook/tidynotebook/pull/675), [PR 667](https://github.com/tidynotebook/tidynotebook/pull/667), [PR 666](https://github.com/tidynotebook/tidynotebook/pull/666))

## 0.29.0 - 2026-12-02

### Added

- Add tasks on a line at the top of the list. Enter saves the task and opens the next line. Add task sits beside the list title. ([PR 643](https://github.com/tidynotebook/tidynotebook/pull/643), [PR 644](https://github.com/tidynotebook/tidynotebook/pull/644))
- Edit the name and description of a saved task in place. Enter or moving focus out saves the change, and Escape restores the saved value. The single-task API response can include `createdAt`. ([PR 656](https://github.com/tidynotebook/tidynotebook/pull/656))
- Match an assignee by a unique first name or name prefix, such as `+Priya`. When more than one member matches, choose the member from a list. Task input also accepts `yesterday`. ([PR 657](https://github.com/tidynotebook/tidynotebook/pull/657))

### Changed

- Use a shared 14 px type scale for body text and controls, 13 px for secondary text and 20 px for page titles. ([PR 653](https://github.com/tidynotebook/tidynotebook/pull/653))
- Open all pickers on a phone as bottom sheets, and align dialogs, sheets and pickers with shared headers, insets and footers. ([PR 654](https://github.com/tidynotebook/tidynotebook/pull/654))
- Show priority as a mark below the task name and use a neutral check box for completion. Show the assignee picker with initials and one-line names. ([PR 641](https://github.com/tidynotebook/tidynotebook/pull/641), [PR 642](https://github.com/tidynotebook/tidynotebook/pull/642))
- Set absolute reminders with the app calendar and a 24-hour time field. Calendars start on the first day of the browser's week. ([PR 646](https://github.com/tidynotebook/tidynotebook/pull/646), [PR 656](https://github.com/tidynotebook/tidynotebook/pull/656))
- Give Time zone its own Settings section, and use the same words for notification actions. ([PR 657](https://github.com/tidynotebook/tidynotebook/pull/657))

### Fixed

- Keep task details and pickers on screen, and keep each value on one line. ([PR 645](https://github.com/tidynotebook/tidynotebook/pull/645), [PR 646](https://github.com/tidynotebook/tidynotebook/pull/646))
- Stop extra notice streams after a tab closes or returns from the back-forward cache. Each tab now uses its own stream, so other tabs no longer show "Reconnecting". ([PR 652](https://github.com/tidynotebook/tidynotebook/pull/652))
- Open wiki links in the editor and published pages instead of showing brackets. Use the link label in headings. ([PR 657](https://github.com/tidynotebook/tidynotebook/pull/657))
- Offer the correct weekday in the monthly repeat preset, refresh members after an invite is created, and explain when sign-up or a related account feature is off. ([PR 657](https://github.com/tidynotebook/tidynotebook/pull/657))

### Operator changes

- Migration 0054 adds a nullable tab ID to notice stream reservations. The application container applies it at start. Each open tab uses one of the eight stream slots of the account. HTTP sync continues when a stream cannot open.

## 0.28.1 - 2026-12-01

### Fixed

- Center Add task under the empty task list text, and keep the empty list in the same place as other empty pages. ([PR 638](https://github.com/tidynotebook/tidynotebook/pull/638))
- Stop a Web Push subscription that the browser does not finish after 20 seconds, and show a message to try again. ([PR 638](https://github.com/tidynotebook/tidynotebook/pull/638))
- Align the empty notification channel text with the other Settings rows. ([PR 638](https://github.com/tidynotebook/tidynotebook/pull/638))

## 0.28.0 - 2026-12-01

### Added

- Create tasks offline and enter deadlines, repeats, assignees and priorities in English. Use Today to find due and overdue tasks. Receive reminders through Web Push or ntfy. ([PR 626](https://github.com/tidynotebook/tidynotebook/pull/626), [PR 628](https://github.com/tidynotebook/tidynotebook/pull/628), [PR 629](https://github.com/tidynotebook/tidynotebook/pull/629), [PR 630](https://github.com/tidynotebook/tidynotebook/pull/630), [PR 631](https://github.com/tidynotebook/tidynotebook/pull/631), [PR 632](https://github.com/tidynotebook/tidynotebook/pull/632), [PR 633](https://github.com/tidynotebook/tidynotebook/pull/633))
- Choose which connected apps can read or change notes and tasks. Workspace exports include tasks, reminders and completion history. ([PR 634](https://github.com/tidynotebook/tidynotebook/pull/634), [PR 635](https://github.com/tidynotebook/tidynotebook/pull/635))
- Drag either sidebar to change its width or hide it. Open task details beside the list on a large screen or in a sheet on a phone. ([PR 625](https://github.com/tidynotebook/tidynotebook/pull/625))

### Operator changes

- Web Push is optional. Use `tools/ops/create-secrets.sh` to generate the VAPID keys, set `NOTESAPP_PUSH_VAPID_PUBLIC_KEY` and `NOTESAPP_PUSH_SUBJECT`, and add `docker/compose.web-push.yaml` to the Compose command. The override gives the private key to the server as `NOTESAPP_PUSH_VAPID_PRIVATE_KEY_FILE`. Set the public key, the private key and the subject together, or none of them. The ntfy channel works without Web Push keys.
- A private ntfy server on your network needs its host name in `NOTESAPP_NOTIFY_PRIVATE_HOSTS`. Reminders use HTTPS only.
- The database migration sets up the `notesapp_worker` role for reminders. It derives the worker password from the runtime database password. Run the migration after a runtime password change. The worker needs no separate secret file.
- MCP clients can request `tasks:read` and `tasks:write`. Existing grants keep their note permissions. To give a connected app task access, start a new consent request and select the Tasks permissions.

## 0.27.0 - 2026-11-29

### Changed

- Use 40 px rows and touch targets, desktop spacing and desktop text on touch screens 768 px and wider. Phone and desktop layouts stay the same. ([PR 621](https://github.com/tidynotebook/tidynotebook/pull/621))

### Fixed

- Put other editors' carets beside the last character at the end of a task line and in wrapped items. Show a caret at the nearest visible edge when it is inside a hidden heading or task mark. Keep the name tag inside the editor. This uses a local pnpm patch for `y-codemirror.next@0.3.6`. ([PR 619](https://github.com/tidynotebook/tidynotebook/pull/619))
- Align update, storage, account, theme sync, trial, template, search, shortcut and note error notices with the content column. ([PR 620](https://github.com/tidynotebook/tidynotebook/pull/620))

## 0.26.0 - 2026-11-29

### Changed

- **Breaking:** `GET /api/workspaces` and the MCP `list_workspaces` tool return one page of up to 500 workspaces. Continue with `nextCursor`. Account-wide MCP search uses a new cursor and asks clients with an old cursor to start the search again. ([PR 615](https://github.com/tidynotebook/tidynotebook/pull/615))

### Removed

- Remove the REST full workspace list and the MCP `offset` argument and `nextOffset` result from `list_workspaces`. ([PR 615](https://github.com/tidynotebook/tidynotebook/pull/615))

### Fixed

- Return only the text and marks of each search excerpt from the MCP `search_notes` tool. A test now compares each MCP read tool with its REST schema. ([PR 614](https://github.com/tidynotebook/tidynotebook/pull/614))
- Keep the undo history of a note when you switch between notes quickly, and read a note again from the server when this device does not hold it. ([PR 616](https://github.com/tidynotebook/tidynotebook/pull/616))
- Pin the `libimagequant` source of the native image build to a commit. ([PR 613](https://github.com/tidynotebook/tidynotebook/pull/613))

## 0.25.2 - 2026-11-28

### Fixed

- List shared workspaces through MCP. `list_workspaces` now returns workspaces with every member role, and it does not fail when the workspace list includes a member count. ([PR 609](https://github.com/tidynotebook/tidynotebook/pull/609))
- Keep the request ID in MCP JSON-RPC error replies, and send `Allow: POST` with HTTP 405 replies from the MCP endpoint. Generated API clients now type the MCP error ID as a string, number or null. ([PR 610](https://github.com/tidynotebook/tidynotebook/pull/610))

## 0.25.1 - 2026-11-27

### Added

- Let the operator read an account's seat usage, including members and open invites across its workspaces. ([PR 606](https://github.com/tidynotebook/tidynotebook/pull/606))

### Fixed

- Show "Copied!" on the Copy link button of an invite, in the invite results and in Members. When a copy fails, show the link in the invite row so that it can be copied by hand. ([PR 605](https://github.com/tidynotebook/tidynotebook/pull/605))
- Show toasts above open dialogs and sheets, and above the action bar of a phone sheet. ([PR 605](https://github.com/tidynotebook/tidynotebook/pull/605))
- Show only the role in the workspace switcher, without the member count. ([PR 605](https://github.com/tidynotebook/tidynotebook/pull/605))

## 0.25.0 - 2026-11-27

### Added

- Invite people to a workspace by email. Members accept or decline an invitation from a link or from the workspace switcher. ([PR 601](https://github.com/tidynotebook/tidynotebook/pull/601))
- Give each member the Owner, Admin, Editor or Viewer role. Viewers can read notes but cannot change them. ([PR 601](https://github.com/tidynotebook/tidynotebook/pull/601))
- Edit a note together in real time. See who is in the note, their cursors and selections. Each member has the same color in Members, History and the editor. ([PR 601](https://github.com/tidynotebook/tidynotebook/pull/601))
- Honor the collaboration switch of the workspace owner's account. When it is off, nobody can send or accept invites to that workspace. Members who joined before keep their access. ([PR 603](https://github.com/tidynotebook/tidynotebook/pull/603))
- Add an optional member limit to each account. It counts the people in all workspaces of the owner, and open invites. Owners and admins see the seats that are in use. ([PR 603](https://github.com/tidynotebook/tidynotebook/pull/603))
- Add `workspace_member_added` and `workspace_member_removed` events to the operator account events. ([PR 603](https://github.com/tidynotebook/tidynotebook/pull/603))
- Add the Tidy Notebook ChatGPT plugin package for the hosted MCP server. Mark note replacements and patches as destructive tool actions. ([PR 469](https://github.com/tidynotebook/tidynotebook/pull/469))

### Changed

- Load optional syntax parsers only when the editor needs them. This makes the main editor script approximately 40% smaller. ([PR 599](https://github.com/tidynotebook/tidynotebook/pull/599))
- Read up to 16 note revisions in each offline sync request and store each batch in one transaction. ([PR 599](https://github.com/tidynotebook/tidynotebook/pull/599), [PR 600](https://github.com/tidynotebook/tidynotebook/pull/600))
- Calculate the word count and outline of large notes in a worker, so that the editor stays responsive. ([PR 600](https://github.com/tidynotebook/tidynotebook/pull/600))
- Merge PRs with merge commits. The fast-forward merge workflows are removed. ([PR 597](https://github.com/tidynotebook/tidynotebook/pull/597))

### Security

- Update Hono to 4.13.18 and the Hono Node.js server to 2.1.8. These versions include request validation fixes. ([PR 596](https://github.com/tidynotebook/tidynotebook/pull/596), [PR 598](https://github.com/tidynotebook/tidynotebook/pull/598))

## 0.24.0 - 2026-11-13

### Added

- Use a compact Find and Replace panel in the editor. Keep the selected match visible, including matches in wide tables.
- Open diagrams in a vector viewer. Diagram text and surfaces follow the selected theme.

### Fixed

- Keep table layouts stable during vertical scrolling and show Find matches at hidden table delimiters.
- Keep accepted document changes until the sync feed confirms them. Send pending changes when a saved version has the same text.
- Keep the current note name when History restores an older version.
- Preserve Settings focus during layout changes and account refreshes. Match loading layouts to their content.
- Keep Settings heading spacing and header dividers consistent. Give the command search field equal inner padding and the correct touch target height. ([PR 594](https://github.com/tidynotebook/tidynotebook/pull/594))
- Correct mobile dialogs, account pages, folder selection, workspace navigation and focus after restore.
- Preserve sign-in return paths, validate form fields together and set page titles for the current screen.
- Keep note counts, outline actions, toolbar spacing and published table regions clear and consistent.

### Changed

- Keep documentation checks focused on integrity, including decisions in nested folders.
- Add local native worker boundary diagnostics. These diagnostics do not establish production worker isolation.

## 0.23.6 - 2026-11-06

### Changed

- Simplify contributor test commands, build prerequisites in dependency order, and use disposable Compose test services. Consolidate design checks, including checks in separate source roots.
- Focus the README on users and contributors and clarify guide source and build references.
- Update the CI Buildx setup action to 4.4.1.

### Fixed

- Keep Markdown table columns readable, including empty and new columns. Wide tables scroll inside the table without widening the note or page. Normal words wrap, and long tokens stay within cell bounds. ([PR 566](https://github.com/tidynotebook/tidynotebook/pull/566))
- Keep empty-cell carets visible after column insertion. Move between existing cells without rewriting Markdown or adding undo history. ([PR 566](https://github.com/tidynotebook/tidynotebook/pull/566))
- Prevent long-table row creation stalls, preserve each table's horizontal reading position after edits, and keep table grids available on plain HTTP origins. ([PR 566](https://github.com/tidynotebook/tidynotebook/pull/566))

## 0.23.5 - 2026-11-04

### Security

- Build libheif 1.23.7, libpng 1.6.59 and Expat 2.10.0 from pinned sources with libvips 8.18.7 in Linux images. Remove prebuilt Sharp fallbacks and update the runtime ip-address dependency to 10.7.5. Native worker memory and access boundaries remain unproved. ([PR 552](https://github.com/tidynotebook/tidynotebook/pull/552))

### Changed

- Add the shared checkout minimum-height token and `checkoutFrameClassName()` recipe. The token is 36.25rem, or 580 px at a 16 px root. Cloud adoption and real Paddle checks remain pending. ([PR 556](https://github.com/tidynotebook/tidynotebook/pull/556))

### Fixed

- Include headings from the full note in the outline. ([PR 555](https://github.com/tidynotebook/tidynotebook/pull/555))
- Use one search-dialog inset and keep bottom spacing for touch input. ([PR 553](https://github.com/tidynotebook/tidynotebook/pull/553))
- Keep folder disclosure surfaces within their rows and reserve the disclosure target width. ([PR 554](https://github.com/tidynotebook/tidynotebook/pull/554))

## 0.23.4 - 2026-11-03

### Security

- Update DOMPurify to 3.4.17, fast-uri to 3.1.9 and 4.2.3, undici to 7.30.1, and qs to 6.17.1. These changes fix 17 dependency alerts. The affected DOMPurify and fast-uri versions ship in v0.23.3. ([PR 548](https://github.com/tidynotebook/tidynotebook/pull/548))
- Update the test-only happy-dom dependency to 21.0.4. ([PR 538](https://github.com/tidynotebook/tidynotebook/pull/538))

### Changed

- Use Node 26.13.0 with matching Docker, local runtime, performance image and source records. Contributors must use this Node version. ([PR 541](https://github.com/tidynotebook/tidynotebook/pull/541))
- Update six runtime dependencies and use one CodeMirror autocomplete version. ([PR 542](https://github.com/tidynotebook/tidynotebook/pull/542))
- Update the build and test toolchain. ([PR 539](https://github.com/tidynotebook/tidynotebook/pull/539))
- Update the pinned MinIO test-service image. ([PR 526](https://github.com/tidynotebook/tidynotebook/pull/526))

### Fixed

- Finish documentation search-index writes before the build stops the search service. This prevents empty or partial search files on slow filesystems.
- Hide inline keyboard hints for touch input. Keep desktop hints and the Keyboard shortcuts reference. ([PR 546](https://github.com/tidynotebook/tidynotebook/pull/546))

## 0.23.3 - 2026-11-02

### Changed

- Plan badges support accent, success and danger tones. Their dots and words state the status on page and card surfaces.
- Usage meters show Almost full from 90 percent and Limit reached at capacity. Task progress keeps its normal fill and supplied text at every value.

## 0.23.2 - 2026-11-02

### Fixed

- Tables use consistent column widths in the editor, published notes and guide. Wide tables scroll with keyboard focus, and long text wraps within each column.
- Account forms, Settings, notes and shared controls use the design system spacing, type and surfaces. Scroll edges remain visible in light and dark modes.

## 0.23.1 - 2026-10-31

### Fixed

- Open notes scroll on phones. Long notes stay within the screen, with the formatting tools and word count visible.

## 0.23.0 - 2026-10-30

### Added

- Administrators can use Users, Mail, Legal documents and Reports inside Settings. Other accounts do not see these sections.

### Changed

- Shared controls use one type, spacing and surface system on desktop and touch devices. Note text keeps its own scale. Menus and their hover states remain distinct in light and dark modes.
- Settings opens over the current note or page. The profile card opens Profile, followed by Security, Preferences, Workspace and Administration groups. Existing Settings links keep working, and the old administrator page opens the Users section.
- Phone dialogs use a sheet with direct drag feedback, a scrolling body and a pinned primary action. Fields and actions stay above the on-screen keyboard. Back, Close and Cancel discard edits and return focus to the control that opened the view.
- The phone drawer keeps part of the note visible. Tree names use one line, and a More menu keeps the action row on one line when space is limited. Published links and Trash are at the bottom of the icon rail, with Trash last.
- Save status uses one short line. Waiting and problem states keep their colours, live messages and details. The status counts waiting saves from the latest edit.
- Every folder choice uses the same tree, arrow keys and filter. New folder is an editable row under the chosen folder. Enter or the check creates and selects it; Escape or an outside press cancels it.
- New note from template shows template names and a filled preview, with the note name and destination in the same dialog. Phone lists and previews use separate levels. Daily notes uses the same folder and template pickers, and short name edits stay on the section.
- Find and replace uses a compact bar with a match count, navigation icons and a Replace row shown on request. Phone options open in a sheet. Existing keyboard shortcuts remain.
- Trash uses Restore and a row menu, with confirmations for permanent deletion. Empty Trash is in the page menu. Trash and Published links show a centered empty state when there are no items. Version history has a short title and readable phone summaries.
- Mail uses one form column with Server, Sign-in and Sending groups. Required fields are marked, Save is enabled when a value changes, and validation appears at the field when saved.
- Storage use and administrator limits use decimal GB. New accounts have a default limit of 5,000,000,000 bytes. Existing byte limits stay unchanged.
- Settings, calendar and action forms load when needed. Triggers preload their code on hover or keyboard focus.

### Fixed

- Undo and Redo keep one live working-copy session and preserve editor focus.
- Code blocks show quiet fences and one focus ring.
- Scroll-edge lines and shadows take no layout space. Close stays in the right header slot on every phone sheet.
- The storage meter shows use in proportion to the limit. A small use shows a thin line.
- Smaller fields do not trigger focus zoom on iOS. Pinch zoom remains available.

### Removed

- The writing tips card on All notes. A stored dismissal on the device is ignored.

## 0.22.1 - 2026-10-27

### Changed

- The notes, folder, template, editor, Settings, Trash and recovery screens use the approved redesign on phone and desktop.
- Undo and Redo are icon buttons with accessible names. Their tooltips stay open when the pointer moves onto them, and Escape closes them without moving focus.
- Each Settings topic has its own page. Old Settings links open the matching topic.
- Note creation shows a simpler destination choice, including No folder.

### Fixed

- The navigation drawer traps focus and locks scrolling only on phone screens. Desktop Tab and scrolling stay free, and Escape returns focus to a visible control.
- A link to a deleted note finds the note in Trash, also when Trash has more than one page. Restored device text has priority over a failed Trash lookup.
- Folder actions are not available until the folder list loads, so a folder cannot be removed from an incomplete list.

## 0.22.0 - 2026-10-26

### Added

- Notes have Undo and Redo controls. Image removal affects one reference and supports Undo.
- Note creation offers template previews and a visible destination. Today and recent notes are easier to find.

### Changed

- Search and export actions show their workspace scope. History shows the comparison baseline.
- Signup, account settings, trial information, and offline settings use clearer actions and status messages.

### Fixed

- Restored notes recover their editor without a page reload. Purged notes keep their terminal state during navigation.
- Search shows pending work and keeps results tied to the current query.
- Template reads, errors, and creation navigation stay tied to the active workspace and request.
- Save status includes open editor work before a checkpoint. Recovered drafts keep their save proof and require a choice when the accepted head changes.
- The Use saved version action archives and removes the same draft in one transaction. A concurrent draft change keeps the newer text and shows a fresh choice.

## 0.21.0 - 2026-10-24

### Added

- Operators can give new member accounts a fixed free trial with initial limits and feature access. Direct signup and invitation acceptance set access in one transaction. Server checks enforce expiry without a login. Existing accounts and default self-hosted behavior stay unchanged.
- Account and operator reads show the fixed trial end and state. Trial screens explain remaining access and the upgrade action, with no card requirement or automatic charge.

### Changed

- Revision-checked paid or manual control changes end a trial. Administrator promotion also ends it. Expiry keeps the original account-creation removal deadline. The internal registration SQL signature changes, so server processes must use the matching schema during an upgrade.

## 0.20.0 - 2026-10-24

### Added

- MCP clients can append text to a note or section, or apply exact range edits with safe retries and receipts.
- Every core email has HTML and plain text from one shared template. Email actions remain readable in dark mode and Proton Mail.
- New accounts get a welcome note. A pending note can complete after account activation through browser session access.
- Public pages share account layouts, the official notebook mark, and a footer. Application and documentation links have generic social previews.

### Changed

- New main and version images publish only to the public `ghcr.io/tidynotebook/tidynotebook` package for `linux/amd64` and `linux/arm64`. Existing `core` tags and digests remain available. Upgrade with the new release's complete image address and digest; do not change only the package name in an old pin. Historical `latest` aliases stay at their old images.
- Versioned image releases run without manual approval. The release environment keeps its version-tag policy and disabled administrator bypass. Both native images pass source and notice checks before publication, and the image index has GitHub OIDC provenance.
- The primary install path selects a stable image by digest. Install and upgrade guidance covers platform selection, backups, migrations, and rollback for both published and source-built images.
- Contributions no longer require a DCO sign-off. Contributions remain under AGPL-3.0-only, with no contributor license agreement.
- CI selects checks for each change. The fast forward merge workflow keeps the exact reviewed head and dispatches main image publication after merge.

### Fixed

- S3 backups include attachments. Backup archives are verified before publication. Restore guidance covers storage targets and mail credential repair; tests verify target contents and refusal safety.
- API-key and delegated reads do not create pending welcome notes, including when a browser cookie is present. Completed session reads preserve welcome timestamps. Expected refusals and unexpected failures have separate log events with fixed levels.
- Checklist text and completed links use muted styles. List dragging keeps the viewport position, and Markdown parsing keeps bounded cached blocks.
- Email and web autolinks use the correct destination. External protocol actions save drafts first and stop when the draft changes.
- Public page scrolling, account error actions, guide contents scrolling, and installation footer links use the shared layouts correctly.

### Security

- Update Node to 26.12.1 and update dependencies and their distribution notices.

## 0.19.0 - 2026-10-15

This release updates tidy notebook.

### Added

- Future images use the core package. Read the official manifest before you move an image pin. ELK diagram requests use the standard layout. Distributions carry license notices and required source. Image checks return safe text, and a failed upload shows one message with Try again. Quick start keeps PostgreSQL data private and permits access through its bind root.
- The guide is rewritten for the person who does each step. New scripts in `tools/ops/` write the secret files, prepare the quick start and select a published image. The account commands now run in the application container.
- Add opt-in OAuth authorization for MCP clients with `NOTESAPP_MCP_ORIGIN`. Add identity tables for OAuth clients, client assertions, client resources, resources, consent, access tokens and refresh tokens. Use safe client registration, opaque tokens and shared refresh rotation.
- Add an opt-in remote MCP server with OAuth resource discovery and bounded grant access.
- Connect an app through a consent page that shows its claimed name, identity and answer destination. Choose read only or read and write, then allow or deny access.
- Connect an assistant to find and read notes through the six MCP read tools. Long notes and lists continue in bounded pages.
- Use a connected AI client with Write access to create, edit, move, or send notes to Trash. A changed note asks the client to read it again before a write.
- Settings shows connected MCP apps and lets you revoke their access.

### Fixed

- Update the Node runtime to 26.10.0.
- Separate release preparation from publication and publish prepared remote artifacts without repeating source tests. Keep latest version writes under one shared publication lock.
- Fix the quick start and image CI configuration. Update affected dependencies and the public contribution and security guides.
- Fix the affected transitive math and compiler dependencies. Keep diagram math and note math on the same fixed renderer release.
- Update Better Auth and its adapters to the release required by the OAuth provider.
- Fix incomplete offline Markdown reads and editor test failures when a parse time limit ends.
- Replicas and operator commands can start together with OAuth on. A database failure stops startup with one clear message.
- Limit OAuth client last-use writes to once a day during token resolution.
- Conditional edits, moves, and moves to Trash refuse a note version that changes before the commit.
- Native source downloads use fixed time bounds and retry temporary network failures during image builds.
- Classify PostgreSQL resource failures as unavailable in storage.
- Recover stopped unpublished release preparation with checked remote absence and fresh notes.

## 0.18.1 - 2026-10-09

This release updates tidy notebook.

### Fixed

- Publish the tested image once and remove the required GitHub build certificate.
- Accept the completed automatic review without a second request.

## 0.18.0 - 2026-10-09

This release updates tidy notebook.

### Added

- Add exact source proof for agent review, landing, and release. Publish a release manifest and the operator contract.

## 0.17.0 - 2026-10-09

This release shows account use against each limit in Settings. It also makes
Billing and account deletion easier to find.

### Added

- Settings shows a meter for storage and each monthly transfer limit. Almost
  full marks use at or above 90% of the limit.

### Changed

- Settings gives Billing its own section when the installation offers it.
  Open billing opens that section.
- Settings names account removal Delete my account. Sign out sits below the
  account card.

### Fixed

- The consent line links to the terms and the privacy notice.
- The terms and the privacy notice use Delete my account for account removal.

## 0.16.2 - 2026-10-08

This patch release makes the account role visible to a service of the
operator.

### Changed

- The deployment plan uses Railway Pro within the compute budget.

### Fixed

- The operator account interface includes the installation role. A service
  can check which account controls apply.

## 0.16.1 - 2026-10-08

This patch release adds a generated API reference to the documentation site.
It shows the authentication rules for personal API keys and browser sessions.

### Added

- The API reference shows each operation, request, response, and schema from
  the OpenAPI contract. You can download the same contract.
- Search and page links include the API reference.

### Changed

- The API key guide links to the generated reference for API details.
- The reference explains how to set the address of your own installation.

### Fixed

- Long section lists scroll so you can reach every operation and schema.
- The contents menu shows the current page on a small screen.

## 0.16.0 - 2026-10-07

This minor release lets you use a personal API key to read and change your
notes from a program.

### Added

- Settings lets you create, name, and revoke API keys.
- An API key gives a program the same account access as the web application.
- The API guide explains how to use a key and save a note.

### Security

- Each key has an expiry date. The application shows its secret only once.
- A password change, account disable, or account removal revokes all API keys.
- A password reset waits for a key creation in progress and revokes that key.

## 0.15.1 - 2026-10-06

This patch release keeps notes in sync after a connection failure and on a
slow connection. The format row on a phone gives more space to its tools.

### Fixed

- A queued save tries again after a connection failure. The offline notice
  clears when the connection works again.
- A save on a slow connection has time to reach the server.
- A large note keeps downloading while data arrives on a slow connection.
  An interrupted download tries again.
- The format row on a phone has no scroll arrows. Swipe the row to reach its
  tools.

## 0.15.0 - 2026-10-05

This minor release gives the operator of an installation controls for each
account, an interface for a separate account service, monthly limits on
transfer, and storage in an S3 compatible store. The source is now licensed
under AGPL-3.0-only.

### Added

- **Account controls.** An administrator can lock an account, set its storage,
  text, published transfer and download limits, and turn teams and
  collaboration on or off for it.
- A locked account signs in to one screen. It can export its notes, remove the
  account, and open the account portal when the installation names one.
- A locked account is removed after its removal time. The account receives a
  mail 30 days and 7 days before the removal.
- **An operator interface.** A separate service of the operator can find an
  account, read and change its controls, remove it, read the account events,
  and read the totals of a month. The interface uses one secret and is off
  when no secret is set.
- Settings opens the account portal for any account when the installation
  names one. A portal can link a person back to a page of the portal through
  the application, and sign-in returns the person there.
- **Monthly limits.** An installation can limit the published transfer, the
  downloads, and the calls to the object store in each calendar month. Past a
  limit, a published page closes and a download waits for the next month.
- **S3 compatible storage.** Uploads, images and imports can live in R2, MinIO
  or Amazon S3. An import goes up in parts, so a large archive passes a proxy
  that limits the size of a request.
- The image takes the commands `migrate` and `serve`, so a replica that serves
  holds no migration secret.
- The environment can name the registration policy. The setting is then
  locked on the accounts page.
- Each secret of the image can come from an environment variable or from a
  file.

### Changed

- The source is licensed under AGPL-3.0-only. A contribution needs a sign-off
  on each commit.
- The open sign-up no longer needs a separate origin for published pages.
- The health probes answer on any host name, so a platform can check a
  replica by its own name.

### Fixed

- A start that fails on a wrong setting now names the setting.
- The container image no longer copies the dependency folders of a local
  checkout.

## 0.14.1 - 2026-10-04

This patch release gives the container image that 0.14.0 did not build.

### Fixed

- The container image builds again. The tag 0.14.0 has no image, and this
  release holds every change of 0.14.0.

## 0.14.0 - 2026-10-04

This minor release gives the product its new name, tidy notebook, and a new
install icon. The source and the container image move to the tidynotebook
organization on GitHub.

### Changed

- **A new name.** The product is tidy notebook. The title of the browser tab,
  the installed application, the mail and the published page show it.
- The welcome note of a new account is "Welcome to tidy notebook". An existing
  note keeps its name.
- The install icon is a ring bound page with a tn monogram. The small mark in
  the application shows the same page.
- The container image moves to `ghcr.io/tidynotebook/tidynotebook`.
- The settings of the server keep their names. An installation needs no other
  change.

## 0.13.2 - 2026-10-04

This patch release keeps the tools, the menus and the caret in view when you
write a note on a phone.

### Fixed

- On a phone, the row of formatting tools stands above the note again. You can
  reach it when the keyboard is closed.
- The slash menu and the other menus open above the keyboard of a phone. A long
  menu scrolls and keeps every item.
- When the keyboard of a phone opens, the caret stays in view. The word count
  gives its row to the text while you type.
- A notice at the top of the screen no longer pushes the foot of the note out
  of view.

## 0.13.1 - 2026-10-03

This patch release gives the container image that 0.13.0 did not build.

### Fixed

- The container image builds again. The tag 0.13.0 has no image, and this
  release holds every change of 0.13.0.

## 0.13.0 - 2026-10-03

This minor release adds a slash menu, a menu and a selection in the file tree,
a preview in History, and a name that comes from the first heading. It also
makes typing, saving, search and the first screen faster.

### Added

- **A slash menu.** Type `/` at the start of a line, or after a space, to
  insert a heading, a list, a block quote or a table.
- **A menu for each row of the tree.** A right click, the button at the end of
  the row, or Shift + F10 opens it. It offers Rename, Move to folder,
  Duplicate, Copy link and more.
- You can select several rows of the tree with Ctrl, Shift or the keyboard,
  then move them or move them to Trash together. F2 renames a row in place.
- **A preview in History.** A version shows its changes and a preview of the
  note as it looked then. History groups the versions by day.
- **A name from the first heading.** A new note that starts with a heading
  takes the heading as its name when you pause.
- Footnotes show in the editor and on a published page.
- Inline math can be `$x^2$`, as in GitHub, Obsidian and Pandoc. A price such
  as `$5` stays text.
- Code shows in colour in more languages. Each code block shows its language
  and a Copy button, in the note and on a published page.
- A typed or pasted wiki link, such as `[[Plan]]`, becomes a normal link when
  the note exists. An import of an Obsidian vault changes its wiki links in
  the same way.
- A note keeps a safe set of HTML, such as `<kbd>`, `<sub>` and `<details>`.
- A published page draws a diagram, highlights code, and shows tasks and
  tables as the editor does.

### Changed

- Find and replace is a band above the note, with Match case, Regular
  expression and Whole word.
- On a phone, the row of tools stands above the keyboard. An arrow shows when
  more tools are there.
- Enter after a typed fence opener writes the closing fence. Enter on an empty
  list item ends the list with a blank line.
- Home on a list line or a quoted line goes to the start of the text.
- Search finds the words of every language. A word finds the longer words that
  start with it, and `cafe` finds `café`.
- The export downloads as a file of the browser. An import takes every zip
  file that an export writes, up to 65534 files and 4 GiB.
- The action that removes a note from the tree is Move to Trash on every
  surface, and the bar after it offers Restore.
- The notice about the storage of the browser shows once, and you can close
  it.
- The database needs the `btree_gin` and `unaccent` extensions of PostgreSQL.
  The Compose image holds both. A database that you run yourself needs the
  contrib modules installed.

### Fixed

- Typing, Ctrl + S, a save to a second device, search and the first screen are
  faster. A large note no longer slows each key.
- All notes shows a long list of notes without delay.
- A save that the server refuses names the limit that it broke, and Retry
  keeps your later changes.
- An error on a page shows Reload and Open all notes, and the sidebar stays.
- The sync status in the sidebar footer shows whole.
- The dialog of keyboard shortcuts fits on the screen.
- A new note no longer says that its links need a connection while online.
- A palette result shows plain text and its folder.
- A disabled button reads as unavailable.

## 0.12.0 - 2026-10-02

This minor release copies a whole note as Markdown from the command palette,
and publishes the guide as a documentation site with search.

### Added

- **Copy this note as Markdown.** The command palette copies the whole text of
  the open note to the clipboard. You do not have to select text first. A
  browser with no clipboard names Export as Markdown instead.
- **A documentation site.** The guide is a site with search in the browser.
  Each page has a Markdown copy, and the site gives the whole guide in one
  file for an AI agent.
- The guide has a reference page for Settings and a reference page for the
  settings of the server.

### Fixed

- The save status no longer names another tab when no other tab is open.
- Each tab of a browser shows that a save is on the server when the save
  arrives there.
- Safari on iPhone and iPad does not zoom the page when you tap a field.

## 0.11.0 - 2026-10-02

This minor release lets an administrator set the mail server and the legal
documents in the application, and lets you insert a template into any note.

### Added

- **Mail and legal documents in Settings.** An administrator sets the mail
  server and the terms and the privacy notice on the accounts page, with no
  file and no restart. Send a test message checks the mail server at once.
- The editor of a legal document starts from the template of NotesApp. Each
  blank of the template is a field, and the text does not save while a blank
  is left.
- **Insert from template.** The command palette inserts a note of your
  template folder at the cursor and fills its placeholders. A template can
  hold the time as well as the date.
- Settings, under Templates, names the template folder of the workspace.
- The person who runs the server can name the mail server as separate values,
  so a user name or a password needs no encoding.

### Changed

- A published page and a legal page follow the light or dark choice of the
  device of the reader.
- The mail override of the hosting files takes the separate values and a
  password file. An installation that keeps one mail URL names the new URL
  override in its list of Compose files.

### Fixed

- An undo and a redo in an open note reach the server.
- The command palette opens with an empty search field every time.

## 0.10.1 - 2026-10-01

This patch release opens a picture of a note in an image viewer, fits a table
to its text, and lets the page of a closed link say what to do next.

### Added

- Select a picture in a note to open it in an image viewer. The viewer fits
  the picture to the screen, zooms it, and copies or downloads it. A picture
  from another site gives Copy link and Open original.
- Select the dark area beside the picture to close the viewer.

### Changed

- A table takes the width of its text and fits the note column. A cell breaks
  a line between words and not inside a word.
- The row and column controls of a table are small grips on its edge. A grip
  marks its row or column while its menu is open or while you drag it.
- The bars under a table and at its right edge add a row or a column at the
  end.
- The page of a link that opens nothing and the page of a link that asks for a
  password show a heading and one sentence that tells you what to do next. The
  password field gets the focus.

### Fixed

- A click on a line below a picture, a diagram, or display math puts the
  cursor on that line and not on the line below it.
- The row and column grips of a table stay on the cell under the pointer and
  on the cell of the cursor after a click.

## 0.10.0 - 2026-10-01

This minor release lets an installation open sign-up to the public, lets you
reset a forgotten password, and lets you import a theme of your own.

### Added

- **Forgot password.** Sign in offers Forgot password when the server sends
  mail. A link goes to your address, works once for 1 hour, and opens a page
  where you choose a new password. Every device then signs out, and a message
  tells you that the password changed.
- **Terms and privacy notice.** The server can show the terms and the privacy
  notice that the person who runs it writes, from two Markdown files. The
  hosting guide holds a template of each, and the server does not start while
  a blank of a template is left.
- Sign in, the sign-up form, the invitation form and Settings link the terms
  and the privacy notice.
- **Import a theme.** Settings, under Appearance, imports a theme file and
  downloads the theme in use as a file. A theme that cannot be read lists each
  colour to correct. An imported theme reaches every device of the account.
- Every page except All notes and the open note has one back control before
  its title.
- A page of two or more sections lists them under On this page beside it.

### Changed

- An invited person accepts the terms and the privacy notice on the invitation
  form, so the account opens with no second step.
- A sign-in before you open the link of your sign-up says to open the link. A
  sign-in of a disabled account says to ask an administrator.
- Every message of the server is plain text and names the product and the
  address of the installation. One address gets at most three messages in an
  hour that a person with no account can cause.
- Accounts is a part of Settings and takes the same layout.
- The name of a page shows once, in its heading.
- The hosting guide adds the mail setup, the domain records that mail needs,
  and the steps that open sign-up.

### Fixed

- A request for a new password answers in the same time for every address.
- Images next to each other on one line all show in the editor, in the order
  that you attached them.
- A formula on a published page keeps its layout.
- The first page of the application loads less code.
- Save and search are faster again.
- A theme name counts each character once, including an emoji.
- A device that missed the delete of an imported theme cannot put the theme
  back.
- The first paint of a light screen draws native controls in the right
  appearance.
- A server that stops right after it starts now stops.
- The two buttons of two list rows no longer touch on a touch screen.

## 0.9.1 - 2026-09-30

This patch release repairs saves across devices, keeps task boxes usable, and
makes notes easier to open and edit on a phone. Settings lets you change your
profile name.

### Added

- Settings lets you change the name that appears with your account.

### Changed

- Bullets and task boxes stay visible while you edit a list item. Select a
  marker to see and copy its Markdown text.
- A task box saves its change at once.

### Fixed

- A note already on your device opens without a brief empty editor or a
  second copy of its name.
- The sidebar scrolls on a short screen, so you can still reach your notes
  when the phone keyboard is open.
- A tap beside a list marker puts the cursor on the item text. A scroll that
  starts on a task box leaves its state unchanged.
- A task box keeps one state when two devices change it at the same time.
- A save of an open note keeps the changes that arrive from another device.
  A tab with no new edit creates no extra version.
- Saves from two tabs of one note reach the server in order.
- The next save tries to store the whole open note again after a local write
  fails. If it still cannot store the note, it shows a message.

## 0.9.0 - 2026-09-29

This minor release shows the changes of your other devices in less than a
second, and repairs sync of a large change.

### Added

- **Live updates.** When you save a change on one device, your other devices
  show it in less than a second. The server tells each browser that a change
  is ready, and the browser reads it. The message holds no note text.
- A browser that cannot keep the connection, for example behind a proxy that
  refuses it, still reads the changes about every 15 seconds.

### Changed

- The tab that syncs for a browser now also reads the notes that its other
  tabs show, so a note open in any tab stays current.
- A proxy in front of the server must pass WebSocket connections to give live
  updates. The hosting guide names the address.

### Fixed

- A device no longer misses part of a large change, for example a move of
  many notes, when it reads the changes after a time away.
- A tab that signs in to another account no longer stops the saves of that
  account in the other tabs of the browser.

## 0.8.0 - 2026-09-27

This minor release lets several people use one installation, each with their
own notes, and lets an installation serve the public safely.

### Added

- **Several accounts.** The first account administers the installation. An
  administrator invites a person by mail or with a link, and the person
  chooses a password and gets their own notes.
- The accounts page lists each account with its role, its state, its last use
  and its storage. An administrator makes an account an administrator or a
  member, disables it, changes its storage limit, or removes it. You never see
  the notes of another account.
- Each account has a storage limit. Settings shows how much of it you use.
- Settings lets you remove your own account and every note in it.
- Settings lists each device that is signed in to your account. Sign out one
  device, or every device but this one.
- An installation can let anybody sign up. The person proves their address
  with a link in a message, and the browser does a short check first.
- An installation can name its terms and its privacy notice. Each person
  accepts them at sign-up, and again before the notes open when a new version
  comes out.
- An installation can show published pages on an address of their own, so a
  harmful page cannot reach an account.
- Each published page has a Report this page link. An administrator reads the
  reports, opens the page, and takes a link down. The owner sees the takedown.
- The operator can invite a person and make an account an administrator from
  the command line.

### Changed

- A new password needs at least 15 characters. Your current password keeps
  working.
- A sign-in needs an address that the installation proved. Every account of an
  installation that upgrades counts as proved.
- The limits of the server and its hourly work now hold across several server
  processes of one installation.
- The note tree uses less space between rows.

### Fixed

- A browser that another account signs in to stops sending your saves until
  you sign in again. The data that another account left on the device goes
  away at sign-in and at sign-out.
- The outline of a note scrolls inside its side panel.
- On a phone, the editor footer stays above the keyboard.
- An empty note list shows one New note action.
- On a touch screen, the name field of a new note takes the focus at once.
- A setting in the environment file of a container now reaches the server.

### Security

- A new password is checked against a list of leaked passwords. The server
  sends five characters of a digest of the password and never the password.

## 0.7.3 - 2026-09-25

This patch release shows each new line of a note as a new line, and repairs
list items that have a second line.

### Changed

- A new line in a note shows as a new line in the editor, in Read mode, and on
  a published page. The text no longer moves when your cursor goes into a
  paragraph or out of it. Press Enter twice to start a new paragraph.
- Shift and Enter start a new line in the same list item or quote. They no
  longer add a backslash to the note.

### Fixed

- A list item with a second line shows that line under the item text. Before,
  the editor showed the second line one character to a line.

## 0.7.2 - 2026-09-25

This patch release lets you change the order of the items of a list, a task
list included.

### Added

- Drag the grip to the left of a list item to move it to a new place in its
  list. The grip shows when you point at the item with a mouse.
- Move item up and Move item down are in the row of tools and in the command
  palette. Alt and the Up arrow or the Down arrow do the same.
- An item moves with its later lines and with the items under it. A numbered
  list keeps its first number after a move.

## 0.7.1 - 2026-09-25

This patch release sends a new note to the server as soon as you make it, and
gives the sidebar a bar that switches between your notes and the calendar.

### Added

- A thin bar at the left edge of the sidebar switches the sidebar between your
  notes and the calendar. The sidebar keeps the view that you chose.
- The menu of a table row and of a table column has Delete table. The command
  palette has it too.

### Changed

- The daily note folder and name format apply when you leave the field or
  press Enter. The Save button is gone.
- The calendar always shows its month.

### Fixed

- A new note, a copy from Duplicate and a new daily note go to the server at
  once. Before, they stayed on the device until you changed them.
- On iPhone and iPad, a drag on the header no longer moves the page up and
  leaves empty space under it.
- The template list in Settings has the same height and shape as the other
  fields in Safari.

## 0.7.0 - 2026-09-25

This minor release adds daily notes with a calendar in the sidebar, and a spell
check in the editor. Each row and column of a table now has a handle and a
menu.

### Added

- **Daily notes.** Each day has one note. A calendar in the sidebar shows one
  month and marks each day that has a note. Select a day to open its note, or
  to make it when the day has no note.
- Open today's note from the calendar or from the command palette.
- Settings has a Daily notes section. Choose a template, a folder and a name
  format of date tokens. You can also open today's note when the app opens.
  These settings follow your account to every device.
- A template fills its placeholders, such as the date and the name, once, when
  a new daily note is made.
- **Spell check.** Your browser underlines a word that it does not know. Code,
  web addresses, HTML, front matter and math stay out of the check.
- Settings has a Spelling section. Clear Check spelling to turn the spell check
  off. Your other devices follow this choice.
- **Table handles.** A handle shows beside the row and above the column that
  you point at. Select it to open a menu that inserts, moves, aligns or deletes
  the row or the column.
- Drag a handle to move its row or its column. Press Escape to stop the drag.
- A bar under a table adds a row, and a bar at its right edge adds a column.
- Paste a row or a range of cells into a cell. The cells fill to the right and
  down, and the table grows when it needs more rows or columns.

### Changed

- The row of formatting tools no longer holds the table tools. The table
  handles, the table bars and the command palette hold the table actions.
- A tool that the arrow keys reach scrolls into view on a narrow screen.

### Fixed

- Backspace and Delete in a table remove text, and never a cell, a row or a
  column.
- A space that you type at the end of a cell stays.
- A drag of a row or a column ends each time you release the pointer.
- A list item that holds inline code shows the spell check mark correctly.
- The month name of the calendar stays whole in a narrow sidebar.

## 0.6.0 - 2026-09-24

This minor release adds a row of formatting tools above the note, so you can
format a note without Markdown. A table now shows as a grid of cells that you
fill in like a spreadsheet.

### Added

- **Formatting tools.** A row above the note holds Heading 1, Heading 2,
  Heading 3, Bold, Italic, Strike through, Inline code, Link, Bullet list,
  Ordered list, Task list, Block quote and Table. Select text and then a tool,
  or select a tool and then type. Select a tool again to remove its format.
- Each formatting tool is also in the command palette.
- On a narrow screen, the row of tools scrolls sideways.
- Table writes a small table with two columns and one empty row.
- **Tables as a grid.** A table shows its cells and never its Markdown
  source. Tab and Shift + Tab move between cells. Enter and Shift + Enter move
  down and up. Tab in the last cell and Enter in the last row add a row.
- While the cursor is in a table, Add a row, Add a column, Remove the row and
  Remove the column join the row of tools and the command palette.

### Changed

- A wide table scrolls sideways inside its own outline. The rest of the note
  stays where it is.
- The tools that change whole lines, such as Heading and Bullet list, show
  disabled in a table.
- The name field keeps a new note name when you press Enter or leave the
  field. Enter then moves the cursor into the note, and Escape gives back the
  name the note has.

### Fixed

- A duplicated note shows its text once.
- A heading, a list or a quote that you start on an empty line puts the cursor
  after its marker.
- A link writes itself at once, so the text you type next lands after it.
- An action from the command palette keeps the cursor in the note.

## 0.5.4 - 2026-09-24

This patch release adds note sorting and tree actions. It also keeps nested
list labels clear while you edit.

### Added

- Sort notes by name, date created, or date updated. Choose either direction
  for each order. This device keeps the order you choose.
- The sidebar puts New note, New folder, Sort notes, and Expand or collapse all
  folders in one row above the tree.

### Changed

- A menu uses a thin line to separate groups of actions.

### Fixed

- A nested ordered list keeps its visible label while you edit its text.

## 0.5.3 - 2026-09-23

This patch release offers Review after two devices join their work, draws
nested ordered lists in the style of their depth, and repairs workspace
deletion.

### Added

- A note whose save joined the work of another device shows a notice with
  Review and Dismiss. Review compares the text you saved with the note now.
- History marks each version that joined the work of another device.
- A nested ordered list reads 1, a, i, in the editor and on the published
  page.
- The editor keeps the numbers of an ordered list in sequence while you
  write. One undo removes the edit and its new numbers.

### Changed

- Settings opens inside the workspace, with the sidebar in its place.

### Fixed

- A workspace that holds notes can be deleted again. Before, the delete
  failed with a server error.
- When this device cannot keep your work, the note and the sidebar state it
  and give the step that helps. Before, the sidebar still read that
  everything was saved.
- The server keeps running when the database ends an idle connection.
- A top level ordered item keeps its number on the same line as its text.

## 0.5.2 - 2026-09-23

This patch release shows when each note was saved again, on every device.

### Fixed

- The note list shows when each note was saved. Before, every note read "just
  now" on a device that had just downloaded the workspace.

## 0.5.1 - 2026-09-23

This patch release opens the local storage of an earlier version again, and
it keeps the work that waited there.

### Fixed

- A browser that ran version 0.4 or earlier opens its local storage again.
  Version 0.5.0 closed editing on such a browser with a storage error.
- The work that such a browser kept and did not send reaches the server. When
  the note changed on another device in the meantime, both texts stay. When
  both changed the same lines, Needs attention keeps your text.
- A note that another device makes shows its text on this device. Before, the
  note could read as empty.
- Two devices that write an older note at the same time no longer put its text
  in the note twice. The server now prepares every existing note once.
- A storage error states the cause and the step that helps, in words.

### Security

- Sign-out removes the text of every note from this device. Before, a copy of
  each note stayed in the local storage.

## 0.5.0 - 2026-09-23

This minor release keeps the work of every device. Two people who write the
same note at the same time now keep both texts, and the note you have open
takes the work of the other device while you write.

### Added

- **Both texts stay.** A save carries the work you did, not the whole note. A
  note that two devices wrote at the same time keeps the text of both, and
  History marks the version that joined them.
- The note you have open takes the work of another device as it arrives. Your
  place in the text stays where it is, and your own undo stays your own.
- A note that you edit after another device moved it to Trash comes back with
  your text.

### Changed

- A deletion never hides text that you have not read. Notesapp refuses it and
  states that the note holds newer work.

## 0.4.0 - 2026-09-22

This minor release makes an update safe for every open tab, and it tells you
when your server needs a newer version of Notesapp.

### Added

- Notesapp asks your server which sync version it serves, before it sends or
  reads anything. When your server needs a newer version, the sidebar states
  that saving waits, and a notice offers the update. Your work stays on this
  device until then.

### Changed

- Update now stores the text of every open tab and closes each of them, then
  starts the new version. A tab that cannot store its text stops the update,
  and every tab stays as it is.

## 0.3.7 - 2026-09-21

This patch release opens a link with one click, and it keeps a long list item
in line with its own text.

### Changed

- One click opens a link in a note. The pointer over a link states what the
  click does.
- A link that holds the cursor shows its Markdown source, so you can still
  change the words and the address. Move the cursor into a link with an arrow
  key, or select the text beside it.
- A web address that you write on its own in the text opens the same way. An
  address inside angle brackets opens as well.

### Fixed

- A list item that is longer than one line keeps each line in step with its
  own text. A checklist item no longer starts again under its box.

## 0.3.6 - 2026-09-21

This patch release brings the current icon to an installed application, and it
puts the task box and the controls of the top bar on their line.

### Fixed

- An installed application shows the current icon. A device that holds an older
  drawing gets the new one.
- A change to the typeface reaches the reader. The browser no longer keeps an
  old font file for a year.
- A task box sits on the line of its text. The box centres on the word beside
  it.
- The controls of the top bar line up with the page below. On a phone the
  drawer button and the account picture stand at the edge of the title.

## 0.3.5 - 2026-09-20

This patch release keeps the note safe when a second device writes it, and it
cleans the top and the bottom of the note screen.

### Fixed

- A note stays correct when a second device saves it. The open note reads the
  new version, and it does not put the old text back.
- A restore from History reaches this device at once. The note shows the
  restored version without a wait.
- The empty bar under the note header is gone. The space above the first line
  moves with the text.
- A line separates the note from the word count. The count no longer reads as
  a line of the note.

## 0.3.4 - 2026-09-20

This patch release adds a hard line break, moves the note name into the
breadcrumb, and repairs the caret, the scrollbar, and the relative time.

### Added

- Shift and Enter breaks a line inside one paragraph. The new line keeps the
  list item or the block quote that the caret sits in.

### Changed

- The note name is the last part of the breadcrumb. The note now starts with
  its text.
- The sidebar Search row is gone. The Search button in the header opens the
  same palette.
- History and Publish are rows of the note menu on a narrow screen.

### Fixed

- The caret stays in the note name while a person types. On a phone the
  keyboard stays open.
- The editor keeps the caret in view after a command. Enter, a heading, a
  list, an indent and a link all move the view with the caret.
- A dark page draws a dark scrollbar. The thumb takes its colour from the
  palette of the theme.
- A relative time follows the clock. The note list, Trash, History and the
  published links all state the time that passed.
- A note screen opens faster after the first visit. The browser starts the
  request for the page while the worker starts.
- A return to the window asks for one sync pass. Two returns close together
  cost one server conversation.

## 0.3.3 - 2026-09-19

This patch release simplifies the Trash delete flow and keeps the Publish
action quiet at rest.

### Changed

- Trash uses Delete for the remove action. The page states that Delete removes
  a note for good.
- A Delete row shows a tick to continue and a cross to keep the note. Clear
  all removes all notes in Trash through the same choice.
- The Publish action in the note header stays quiet at rest. It gains a fill
  only when a pointer or the keyboard reaches it.

## 0.3.2 - 2026-09-19

This patch release makes the live preview and the published page render the
same Markdown.

### Added

- Alert block quotes show their tone and title in the live preview and on a
  published page.

### Fixed

- An external picture over HTTPS loads when it reaches the screen. The request
  sends no referrer.
- A soft line break joins one paragraph. A hard line break stays on a new line.
- A table inside a list or a quote keeps its columns and indentation.
- A reference image resolves through its definition in the live preview.
- A Mermaid diagram can recover from a slow load or a render failure.
- Strikethrough needs two tildes. One tilde stays as text in every Markdown
  surface.

## 0.3.1 - 2026-09-18

This patch release corrects the note loader, the folder tree marks, and the
note name field. It also gives the product one neutral mark.

### Changed

- The install icon and the application mark use one neutral N with an
  underline. The application renders all installed icons from the one vector
  source.

### Fixed

- The note screen shows no text from another note. A loader result reaches the
  editor only when it names the open account, the open workspace, and the open
  note.
- The note name field no longer requests stored personal data. It tells the
  browser that the name is application content.
- The All notes row, a selected folder, and the open note no longer touch the
  marked row below them as one band. One spacing step now separates each pair.

## 0.3.0 - 2026-09-18

This release gives the interface one face, one accent, one edge and one recipe
for every control, so it reads as a finished product on every device. It
closes the seven interface rows of the 0.3.0 milestone. The fixed rows that
this milestone also lists shipped in 0.2.1 and 0.2.2 and are recorded there.

### Added

- **One typeface.** The application is set in Geist, with Geist Mono for code
  and keyboard hints. Both are served by the application itself, so the
  product looks the same on every device and makes no request to a third
  party.
- **A header that knows where you are.** The frame header shows the workspace,
  the folder and the open note as a breadcrumb, the actions of the open screen
  (History, Publish and a menu of the rest for a note), Search with its key
  hint, and your account. The wordmark now appears on the sign in screen only.
- **Key caps.** Every keyboard hint draws one cap for each key, with the
  Command, Shift and Option signs on an Apple device and Ctrl, Shift and Alt
  elsewhere.
- **A design guide and a design gate.** `docs/development/design.md` states the
  system every screen follows, and `pnpm lint` refuses a control that leaves
  it: an icon off the grid, a label in capitals, a dashed edge, an off scale
  size or radius, a colour class that names no token, a hand written control.

### Changed

- The default theme paints the one action of a screen in ink and keeps its
  blue for a link, the focus ring, the caret and the selection. The app mark
  and the avatars are monochrome. A screen has one primary button.
- The sidebar is a column of rows: the workspace switcher, Search, New note,
  the Folders label with its New folder action, the tree without guide lines
  or rings, and the footer rows with the sync state as a dot.
- Every button, row, field and keyboard hint reads one recipe, with one focus
  treatment. A field and a secondary button wear the soft divider as their
  edge. The dark component edge marks a checkbox, a task box and a drop
  target only.
- The note surface: muted list markers, a drawn task box, a quiet quote bar,
  a code block as one card, a link with a soft underline, a table with one
  rule, no active line fill, and no rules around the name or the word count.
  The heading ramp stops under the note name.
- The command palette gives every action the same icon as the sidebar and the
  menus. The account menu gives every row an icon.
- Empty states have no box. A notice takes a tone surface and a mark. Settings
  is a page of sections with a segmented appearance control. The undo bar of
  the trash is one toast primitive. The published page reads the same classes
  as the application.
- Icons are drawn at a stroke of 1.5 and render at 16 px in a control and
  20 px in an empty state. Six unused icons are gone.

### Removed

- **The browser test suite.** The Playwright journeys, their configuration and
  their CI job are retired. The gate is `pnpm verify`: the unit tests beside
  each module, the integration tests against a real database and server, the
  design gate, typecheck, lint, format and the build.

## 0.2.2 - 2026-09-18

This hotfix repairs the installed application update flow.

### Fixed

- Update now recognizes the sync lease of the current tab. It no longer says
  that another tab blocks the update when the current tab holds the lease.
- Update now stores the open draft and stops all sync work before it closes
  local storage.
- The page now waits for the new service worker to become active before it
  reloads. The update notice also follows a worker while it installs.

## 0.2.1 - 2026-09-18

This intermediate release separates notes into workspaces, gives the interface
clear depth, and fixes the main faults found after 0.2.0. It closes 10 rows of
the 0.2.1 milestone.

Before an existing installation starts this release, set
`NOTESAPP_DATABASE_DIR`, `NOTESAPP_STORAGE_DIR` and `NOTESAPP_SECRETS_DIR`.
These values no longer have defaults. Each value must point at the directory
that holds the installation data now. Do not point an upgrade at new empty
directories. The database migrations run in the application container, as
before.

### Added

- **Workspaces.** Keep personal notes and work notes in separate workspaces.
  The workspace control in the sidebar lets you switch, make, rename and
  delete a workspace. Search, Trash, History and published links each show the
  workspace that is open. An account always keeps one workspace, and a save
  continues to sync when you switch to another workspace.
- **A clear interface depth.** The application uses three surface planes,
  named elevation and motion, stronger dividers and one centred note column.
  The note name is the main heading of the note screen again.
- **A neutral default theme.** A new preference starts with the neutral
  Default family. A stored theme choice does not change.

### Changed

- The database, stored files and secrets must use host directories that the
  operator names. Compose stops with a clear message when one of the three
  directory values is missing. This keeps service-owned data outside the
  checkout and keeps repository commands able to read the checkout.
- A menu opens on the screen instead of inside the box that holds its trigger.
  A row menu can stay visible at the edge of a long folder tree.

### Fixed

- Renaming a saved note now creates a version, so the new name reaches the
  server and the other devices.
- A deep folder name keeps usable space, and a menu near the edge of the
  screen is no longer cut off.
- A table now follows the same centred measure as the other note content.
- A published page loads the style for mathematics and serves its font files
  with the correct type.
- An offline application no longer answers a published link with the private
  application screen.
- History tells a failed picture read apart from a version that has no
  picture.
- A failed server start closes the resources that it opened and gives the
  operator one message that names the settings to check.
- Database connection waits and an idle import body now stop after their
  bounds, so they do not hold a request without limit.
- Rows, empty states and note side regions now have names that assistive
  technology can tell apart.

### Security

- The page form and the unlock operation of one published link now share one
  attempt bucket, so changing the operation does not give more password
  attempts.

## 0.2.0 - 2026-09-16

This release opens the first path that serves a reader with no account, brings
tables and backlinks to the note surface, and puts the deployment behind an
optional TLS front. It closes 56 rows of the 0.2.0 milestone.

An installation that runs 0.1.0 or 0.1.1 must set two values before it starts.
See Changed below for `NOTESAPP_PORT` and for the origin list that replaces
`NOTESAPP_ALLOWED_HOSTS`. The server stops at startup with a message that names
each value, so no installation starts with a stale setting. The migrations run
in the application container, as before.

### Added

- **Published read-only links.** Publish a note or a folder and share one
  address. A link takes an optional password and an optional expiry, and you
  revoke it at any moment. Publish sits in the command palette and in the menu
  of a folder row, and Published links lists what the workspace publishes,
  beside Trash.
  The reader gets a sanitized page with no account, no cookie and no write.
- **Tables.** A table renders in the note surface and in Read mode, and the
  editor keeps its source editable.
- **Backlinks.** A note lists the notes that link to it. The list is derived on
  the device from the note bodies it already holds, so the link syntax stays a
  standard Markdown link.
- **Front matter.** A note keeps a YAML front matter block through a save and a
  render, so the stored Markdown stays portable.
- **An optional TLS front.** `docker compose --profile tls up -d` starts Caddy
  in front of the application. It answers `NOTESAPP_DOMAIN`, gets the
  certificate on its own, passes the original `Host` header, and adds the
  forwarded headers. A default `docker compose up` starts the application
  alone, as before.
- **A folder inside a folder.** New folder takes the folder you selected, the
  folder row offers New folder in this folder, the dialog states the parent it
  takes, and Enter creates the folder.
- **The sidebar width belongs to you.** The sidebar has four named widths and a
  collapsed state. A drag on its edge, the arrow keys on that edge,
  `Cmd or Ctrl + \`, the header button and a palette action all reach it.
- **A loading state.** A screen that waits shows the shape of what arrives,
  instead of a sentence.
- **A key hint that matches the platform.** A shortcut shows the key icon of
  the machine you use.

### Changed

- The command palette opens with `Cmd or Ctrl + P`, so `Cmd or Ctrl + K`
  inserts a link.
- The port that the server listens on is `NOTESAPP_PORT`, and it no longer
  follows the port of `NOTESAPP_ORIGIN`. The public address and the listening
  socket are two different things behind a proxy. An installation that names a
  port in its origin and no `NOTESAPP_PORT` stops at startup with a message
  that names the value to set. The Compose file and the image set it already.
- An installation now names the addresses it serves as full origins. Set
  `NOTESAPP_ORIGIN` to the one public origin, and name a second address in
  `NOTESAPP_ADDITIONAL_ORIGINS`, with its scheme and its port. The host list
  `NOTESAPP_ALLOWED_HOSTS` is gone: an installation that still sets it stops at
  startup with a message that names the two values to set.
- The shutdown is a drain. The server stops taking new requests, finishes the
  requests it holds, and then closes.
- `/health` and `/ready` are operations of the API contract, so the response
  check covers every address that an operator configures. Readiness reads the
  pool that the deployment already serves from, so a repeated probe opens no
  connection of its own.
- A task box stays a control while you edit its line, so you tick an item on
  the line you are writing.
- The open note selects its folder, and a note list that still loads cannot
  reset that choice.
- The note list refreshes in the background. A window focus no longer empties
  the tree and no longer puts a placeholder over it.
- A read surface tells an empty answer apart from a failed read, so an empty
  state never stands for a server that did not answer.
- The service worker stays out of the first load, it claims no client, and the
  build names its precache and the cache that holds it. It stands aside for a
  request it holds no answer for.
- Every log record goes through one module.
- A move and a deletion are each one operation of the local store, so a save
  from another device no longer reverts them.
- The browser gate runs in parallel workers, and each worker owns its whole
  stack.
- A type assertion is refused across the source. A value of an unknown shape
  reaches its type through a guard or a parser that fails loudly.

### Fixed

- Deleting the only child folder no longer removes its parent folder.
- A table no longer reads as raw text in the note surface.
- A save that the server refuses is no longer reported as an empty save queue
  in Settings.
- The backlinks panel names a failed read instead of reporting no inbound link.
- A revoked link leaves the list of the owner.
- A dialog no longer moves focus back to its opener in the middle of a
  keystroke, so a typed folder name lands in the field.
- A folder made from the menu of a closed row is on the screen at once.
- The caret mark of a line stops at the content box, so a heading shows no
  tall empty band over its own text.
- The tree marks the open note and the selected folder with two different
  marks, so a note under its own folder no longer reads as one band of colour.
- The note name and the note text share one left edge, and the gap between
  them is the gap of the scale.
- A block quote renders with a left bar, in the GitHub style.
- The active line stays clear inside a code block.
- The New folder icon has the body and the size of its neighbours.
- A missing asset answers 404, not the application shell.
- Firefox opens a note address directly and still loads the first lazy chunk.
- The welcome note is seeded on both first-account paths.
- The editor keeps the work that scales with the document off the keystroke
  path, and the diff worker carries no editor engine.
- The local store revalidates in bounded chunks, and the file list load is
  bounded.
- The first run of `pnpm lint` passes in a fresh checkout with no prior build.

### Security

- The setup routes and the authentication routes carry an attempt limit.
- One list decides which origins the installation serves. The cookie write
  check and the identity routes read that one list, and no scheme and no port
  is added to it, so the shipped defaults no longer trust an address that
  nobody named.
- One value decides whose forwarded headers the installation believes.
  `NOTESAPP_TRUSTED_PROXIES` names the proxies in front, it is empty by
  default, and the identity routes read the address that the server resolved
  instead of a header of the caller. A caller can no longer state an address of
  its own choice and pass the attempt limit of the sign-in screen.
- The first-run setup write checks the origin of the request.
- An attachment download states its disposition and its name, so no stored file
  renders in the browser as a document of this origin.
- An attachment upload has a per route timeout and a bounded idle body.
- A published link holds a hashed token. Its password goes through the hasher
  of the account path, its attempts are bounded, and the reader path refuses
  every write.
- A problem document of the reader path carries no secret address.
- The setup compensation is safe: a failed first account leaves no partial row.
- A migration run takes an advisory lock, so two containers cannot migrate at
  the same moment.

## 0.1.1 - 2026-09-15

A rebuild of the image on a new Node base image. The tag also carried the work
that was in progress toward 0.2.0, which the entry above records.

## 0.1.0 - 2026-09-13

The first public release. NotesApp is a self-hosted Markdown notes
application for one person. A large part of the change is removal: the
multi-user and remote-integration surface that no screen and no route reached
is gone.

There is no earlier release, so an upgrade note is not needed. Every
installation starts from an empty database.

### Added

- **Trash.** Deleting a note moves it to Trash. Trash lists the deleted notes
  with Restore and Delete permanently, and shows an undo notice after a
  delete. Delete permanently releases the attachment bytes that no live
  revision references.
- **Needs attention.** A save that the server refuses for good is kept on the
  device and listed on its own screen, reachable from the save state. Each
  row offers Retry, Save as new note, Copy text and Discard, and states the
  cause in one sentence.
- **Stale draft handling.** When the device holds unsaved text written over an
  older version of a note, the note screen states that and lets the person
  choose. Taking the latest version keeps the older text under Needs
  attention.
- **Superseded save notice.** When a save became the latest version because
  the note also changed elsewhere, the application says so and points at
  History, where the other text is kept.
- **Note size messages.** A note that is too large or too deeply nested to
  render is refused with a sentence the author can act on, instead of a
  server error.

### Changed

- The first `docker compose up` is safe with no edit beyond the origin. The
  listener is published on `127.0.0.1`, the allowed-host list holds the host
  of the origin only, `NOTESAPP_ORIGIN` is required and has no default, and
  both services rotate their container logs.
- Database migrations run in the application container entry point, with the
  migration role, before the server starts with the restricted runtime role.
  The separate one-shot migration service is gone.
- The database and the attachment store are host bind mounts, so the host
  encryption check and the backup and restore scripts name the same paths.
- The container health check sends the host name that the deployment serves.
- The image name is a Compose variable, so a version tag can replace `latest`.
- The Markdown package keeps two limits, the document size and the nesting
  depth, instead of thirteen.
- The API contract shares its repeated schemas and caches its validators, so
  the server starts faster.

### Removed

- The remote integration surface: the remote MCP server, the OAuth
  authorization server, agent tokens and the `mcp-stdio` app. Only the session
  cookie authenticates a request now. An MCP adapter returns in a later
  release.
- Public share pages and the `/s/` URL prefix.
- Wiki links `[[...]]` and backlinks. Link to another note with a standard
  Markdown link.
- Named checkpoints. A save creates one version; History lists them.
- Invitations, members, workspace roles and ownership transfer. There is one
  user and one workspace, and the workspace has no screen.
- Conflict branches, on the server and in the browser store. History stays one
  line.
- The purge, recovery and offline status screens. Their useful parts moved
  into Trash, Needs attention and Settings.
- The `/metrics` route and the write pause.

### Fixed

- A save whose parent moved is placed after the current head and reports the
  head it passed, so no save silently removes text its author never saw.
- A rebase across a deletion or a rename boundary is refused with
  `stale_head`, so a stale save cannot resurrect a deleted note.
- A stale delete no longer removes newer text. The note stays and the
  application says so.
- A purged note leaves the local cache, and a restore returns it.
- A stale delete draft no longer describes a restored note.
- The editor keeps its base version after the draft row is removed.
- Purge no longer removes an upload that is still in flight, and it now
  deletes the attachment bytes it should.
- The phone header no longer scrolls sideways.

### Security

- The unauthenticated `/metrics` route is removed.
- The consent-free OAuth authorize route is removed with the OAuth server.
- The default deployment no longer carries a private network address as its
  origin, no longer binds every interface, and no longer accepts any host
  name.
- `.dockerignore` keeps the secret, storage, database, report and document
  trees out of the build context.
