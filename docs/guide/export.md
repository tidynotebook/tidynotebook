# Import and export

Your notes are plain Markdown files. You can take them out, or bring notes in,
at any time.

## Export

- **One note:** select **Export as Markdown** in **Note actions**.
- **A workspace:** select **Export this workspace** in **Settings** >
  **Export and import**.

The workspace export is a zip file:

| Path                          | Content                                     |
| ----------------------------- | ------------------------------------------- |
| `Folder/Note.md`              | Each note, at its folder path.              |
| `attachments/`                | Your images.                                |
| `.tidynotebook/manifest.json` | Export details.                             |
| `.tidynotebook/tasks.json`    | Your tasks, with reminders and completions. |

The export holds the versions that your server has. It does not hold notes in
Trash or older versions. Export needs a connection.

## Import

Select **Import workspace** in **Settings** > **Export and import**, and choose a
zip file of Markdown files and images. The import goes into the open workspace.

- Paths and relative links stay as they are.
- The import stops if a path is already in use.
- App folders such as `.obsidian`, `.git` and `__MACOSX`, and files that are not
  notes or images, are skipped.
- Tasks in `.tidynotebook/tasks.json` are not imported.

### Obsidian vaults

Zip the vault and import it. Images move to `attachments/`, and wiki links such
as `[[Plan]]` and `![[photo.png]]` become Markdown links.

## Limits

A zip file holds up to 65534 files and 4 GiB. Split a larger workspace into two
workspaces before you export it.
