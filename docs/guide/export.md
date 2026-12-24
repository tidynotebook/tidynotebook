# Import and export

Bring in notes that you already have, or take a copy of all your notes.

Your notes are plain Markdown files (`.md`), so many other apps can open them.

## Bring in your notes

1. **Make a zip file**

   Put your Markdown files and pictures in one folder, and make a zip file of
   it. If your notes are in another Markdown app, use the folder where that app
   keeps them.

2. **Open the workspace**

   The notes go into the workspace that is open. For a large number of notes,
   [make a new workspace](workspaces.md) first.

3. **Import the file**

   Open **Settings**, then **Export and import**. Beside **Import workspace**,
   select **Import** and choose the zip file.

Your notes are now in the sidebar, in the same folders as before. The app also
does this for you:

- It puts pictures in the folder `attachments` and corrects the links to them.
- It changes links such as `[[Plan]]` and `![[photo.png]]` to normal Markdown
  links.
- It leaves out files that are not notes or pictures, and the settings folders
  of other apps. It tells you what it left out.

If a note with the same name is already in the same folder, the import stops.
Rename one of the two notes and import again.

If a note is not plain UTF-8 text, the import stops before it saves a note, and
tells you the name of that note. Save the note as UTF-8 and import again.

## Export one note

Open the note, select **Note actions**, and then select **Export as Markdown**.
Your browser downloads the file.

## Export all your notes

1. Open the workspace that you want to export.
2. Open **Settings**, then **Export and import**.
3. Beside **Export this workspace**, select **Export**.

Your browser downloads a zip file. If the workspace is large, you get more than
one file. Select **Download next part** after each one.

The zip file has:

- your notes, in their folders
- your pictures, in the folder `attachments`
- your to-dos, with reminders and finished ones, in the file
  `.tidynotebook/tasks.json`

It does not have notes that are in Trash, or older versions of notes.

An export works on every plan. It needs a connection, and it has only the text
that is already on the server. If something is waiting at the bottom of the
sidebar, wait until the message goes away.

## Good to know

- If you import an export again, you get your notes and pictures back. The
  to-dos do not come back, because the app does not import them.
- One zip file can have up to 65,534 files and 4 GiB. If you have more, make
  smaller zip files and import each one.
