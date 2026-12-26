# Import and export

Bring in notes that you already have, or take a copy of all your notes.

Your notes are plain Markdown files (`.md`), so many other apps can open them.

## Bring in your notes

You can import Markdown files (`.md`), text files (`.txt`), Word documents
(`.docx`), pictures, a folder of them, or a zip file. If your notes are in
another Markdown app, use the folder where that app keeps them, or its Markdown
export.

1. **Open the import**

   In the sidebar, open the menu of **All notes** and select **Import notes…**.
   The same item is in **Settings**, then **Export and import**.

2. **Choose the files**

   Select **Choose files** or **Choose a folder**. On a computer, you can also
   drop the files on a folder in the sidebar.

3. **Look at what comes in**

   The app shows how many notes and pictures come in and which files stay out.
   Nothing changes before you select **Import**. You can choose the folder that
   gets the notes, or put everything in a new folder. If your files have one top
   folder, the new folder takes its place.

4. **Select Import**

   You can close the window and continue to work, but keep the app open. A
   message tells you when the import ends. Until the server stores the notes,
   you can select **Stop the import**, and nothing comes in.

If the workspace has a note or a picture with the same name already, you choose
what to do:

- **Keep both** gives the new file a number in its name.
- **Skip** leaves the new file out.

An import never changes or replaces the notes that you have.

Your notes keep their folders. The app also does this for you:

- It puts pictures in the folder `attachments` and corrects the links to them.
- It changes links such as `[[Plan]]` and `![[photo.png]]` to normal Markdown
  links.
- It changes web pages (`.html`) to notes.
- It leaves out files that are not notes or pictures, damaged files, and the
  settings folders of other apps. It tells you which files it left out.

An import needs a connection. If the connection stops, the app tells you. Select
**Retry the import** to continue, or **Cancel the import**. If you close or reload
the page while an import runs, the browser asks you first.

The app also reads text in UTF-16 and in the older encoding of Windows. A file
that is not text stays out, and the report tells you its name.

### Notes from Notion

In Notion, export your workspace or a page as **Markdown & CSV**, with the
subpages. Then choose the zip file that Notion gives you. If there is more than
one, choose all of them together. The app also does this:

- It removes the long code that Notion adds to each name.
- It keeps the links between the pages, and the pictures.
- It changes callouts to quotes.
- It makes a note with a table from each database. Each row opens its page, but
  a row does not when a different row has the same title.

A database with more than 10,000 cells stays out, and the report names it. The
pages of its rows come in. A view of a database that Notion does not put in the
export has a link that does not open.

### Notes from Evernote

In Evernote, export a notebook in the **ENEX** format. Then choose the `.enex`
file. You can choose more than one. The app also does this:

- It puts the notes of each file in a folder with the name of that file.
- It keeps the text styles, underlines, highlights, lists, tables, blocks of
  code, pictures and tags.
- It keeps checkboxes, and changes tasks to checkboxes at their place in the
  note.
- It changes a link to another note to a link that works here, when you import
  the two notes together and only one note has that title.
- It writes in the properties of the note the days when you made and changed it,
  and the address of the web page that you clipped.

These parts of a note do not come in: PDF files and other files that are not
pictures, encrypted text, fonts, the colors of text and highlights, and the
reminders and due dates of tasks. A note keeps the names of the files. Encrypted
text stays in Evernote.

### Documents from Word

Choose the `.docx` files. Google Docs, LibreOffice and Pages can save a document
as `.docx` too. Each document becomes one note. The app also does this:

- It keeps the headings, text styles, underlines, highlights, links, lists,
  tables, blocks of code, footnotes and pictures.
- It keeps checkboxes. It changes equations to formulas, and the signs of the
  fonts Symbol and Wingdings to characters.
- It gives a list with letters or Roman numbers the numbers 1, 2 and 3.
- It uses the text as it is after the tracked changes.
- It does not load a picture from the web. The note has a link to it.

These parts of a document do not come in: comments, headers and footers, text
boxes, hidden text, parts that Word keeps in another file, charts, drawings, the
table of contents, the numbers of headings, fonts and colors. The preview tells
you when a document has comments, headers, footers, text boxes, hidden text or
parts in another file.

If a chart, a drawing, an equation or a symbol cannot come in, the note says so
at that place, for example _Equation left out_. The note has the name of a
picture in a format that a browser does not show, such as EMF, WMF or TIFF.

A file with a password and a file in the old `.doc` format do not open. Remove
the password, or save the file as `.docx`. A note can have 1 MB of text, so a
longer document stays out. Divide it first.

### Notes from Bear

In Bear, make a backup of your notes. Then choose the `.bear2bk` file. The app
also does this:

- It puts the notes in the folder `Bear`, and the archived notes in the folder
  `Archive` below it.
- It keeps the text, the tags, the pictures and the links between notes.
- It writes a tag with spaces, such as `#my big plan#`, with hyphens:
  `#my-big-plan`.
- It writes in the properties of the note the days when you made and changed it,
  and if it was pinned.
- It leaves out the notes in the trash and the notes with a password. Remove the
  password in Bear first to import such a note.

PDF files and other files that are not pictures stay out, and the report names
them. TextBundle and TextPack files of other apps, such as Ulysses, work too.

### Notes from Google Keep

On the Google Takeout page, export only **Keep**. Then choose the zip file that
Google gives you. If there is more than one, choose all of them together. The
app also does this:

- It puts the notes in the folder `Keep`, and the notes from your archive in the
  folder `Archive` below it.
- It changes your labels to tags, and the items of lists to checkboxes.
- It keeps the pictures and the links that Keep saved, with their titles.
- It writes in the properties of the note the days when you made and changed it,
  and if it was pinned.
- It leaves out the notes in the trash and their pictures.

These parts of a note do not come in: text styles such as bold, the levels of a
list, colors and backgrounds, reminders, the people with access, and sound
recordings. A note keeps the name of a recording or of a picture that is not in
the export.

## Export one note

Open the note, select **Note actions**, and then select one of these:

- **Export as Markdown** downloads the text of the note.
- **Export as HTML** downloads one file with the look and the pictures of the
  note. It opens in each browser, also without a connection.

The HTML file has no script and asks no server. It does not have the properties
and the comments of the note, or the address of another note. A picture of
another website is a link. A diagram shows its source. The file takes 15 MB of
pictures, and a message tells you when a picture is not in the file.

A camera writes data in a picture, such as the place, the date and its own name.
The HTML file, a shared file and a note printed with **Print note** do not have
this data. The print command of the browser can keep it. The zip file of an
export is your own copy, so its pictures keep it.

## Share a note with another app

Open the note, select **Note actions**, and then select **Share…**. Select
**Text** for the words of the note, or **File** for the HTML file. Then select
**Share** and choose the app. Nothing leaves your device before you choose.

You see **Share…** only if your browser has a share window. Most phones have
one. To give a person a link in place of a copy, [publish the
note](published-links.md).

## Export one folder

In the sidebar, open the menu of the folder and select **Export as ZIP**. Keep
the window open until your browser saves the file.

The zip file has the notes of the folder and of the folders in it, and the
pictures that these notes show. The notes keep their place, so the links between
them work after you unpack the file. A link to a note in a different folder does
not open. Tasks with a date or a reminder are not in this file. For these,
export all your notes.

If a note or a picture does not load, the app tells you before you save the file.
A folder can have up to 250 MB. An import of the zip file puts the notes and the
pictures back in the same folders.

## Export all your notes

1. Open the workspace that you want to export.
2. Open **Settings**, then **Export and import**.
3. Beside **Export this workspace**, select **Export**.

Your browser downloads a zip file. If the workspace is large, you get more than
one file. Select **Download next part** after each one.

The zip file has:

- your notes, in their folders
- your pictures, in the folder `attachments`
- your tasks, with reminders and finished ones, in the file
  `.tidynotebook/tasks.json`

It does not have notes that are in Trash, older versions of notes, or the list of
folders that are read-only for AI apps.

The zip file has the name of the workspace.

An export works on every plan. It needs a connection, and it has only the text
that is already on the server. If something is waiting at the bottom of the
sidebar, wait until the message goes away.

If the download stops before the end, export again.

### A file with the name `Missing pictures.txt`

The zip file has this text file only if the server cannot find some of your
pictures. All your notes are in the zip file, and the text file has the paths of
the pictures that are not. The app also tells you how many there are. If you get
more than one zip file, each one names only its own pictures.

A device that showed such a picture before can still have it. Do not delete the
data of the app on your devices, and tell the person who runs your server.

An import leaves this text file out.

## Good to know

- If you import an export again, you get your notes, pictures and open tasks
  back. Finished tasks and tasks from Trash stay out. A task that is in the
  workspace already does not change, so you can import the same export two times.
- A task of a person who is not in the workspace has no person after the import.
  In a workspace with only you, it is yours.
- A name with `?`, `:`, `"` or `|` goes into a zip file as it is. Windows does not
  permit these signs in file names. An import into Tidy Notebook keeps them.
- One import can have up to 65,534 files and 4 GiB. If you have more, import one
  folder at a time.
- A note can have up to 1 MB of text, and a picture up to 20 MB.
