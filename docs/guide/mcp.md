# Connect an AI assistant

This page is for the person who connects an AI assistant to their notes.

An assistant connects through the Model Context Protocol (MCP). You sign in
to Tidy Notebook and choose what the app can do. You can end its access in
Settings.

## Choose your server

**Tidy Notebook cloud:** use `https://mcp.tidynotebook.com/mcp`. Sign in with
your account at `https://app.tidynotebook.com`. If you need an account, follow
[Getting started](getting-started.md#sign-up-for-cloud) first.

**Self-hosted:** ask the server operator for the full MCP address. The operator
must [turn on MCP](self-hosting.md#turn-on-mcp). The address is the configured
MCP origin followed by `/mcp`. It can use a different host from the application.
Use an `https://` address for an installation that you access over a network.
In the commands below, replace `https://mcp.tidynotebook.com/mcp` with that
address. Sign in to your own installation when the browser opens.

A personal API key does not work at this endpoint. Use browser OAuth sign-in.
You do not need to copy a password or token into the assistant configuration.

## Connect Claude Code

Install [Claude Code](https://code.claude.com/docs/en/setup) first. In a terminal, run:

```bash
claude mcp add --transport http --scope user tidy-notebook https://mcp.tidynotebook.com/mcp
claude mcp login tidy-notebook
```

The server is available to your user across projects. Complete
[Allow access](#allow-access) in the browser. Then run `claude` and enter
`/mcp` to check the server. You can also start authentication from `/mcp`:
select **tidy-notebook** and start authentication there.

Command syntax was checked against Claude Code 2.1.310 help and the
[official MCP instructions](https://code.claude.com/docs/en/mcp#authenticate-with-remote-mcp-servers)
on 25 October 2026.

## Connect Codex

Install [Codex CLI](https://developers.openai.com/codex/cli/) first. In a terminal, run:

```bash
codex mcp add tidy-notebook --url https://mcp.tidynotebook.com/mcp
```

If the add command starts browser sign-in, complete
[Allow access](#allow-access). To start sign-in separately, run:

```bash
codex mcp login tidy-notebook
```

Complete the browser steps, then run `codex`. Enter `/mcp` to check the server.

Command syntax was checked against Codex CLI 0.164.0 help and the
[official OpenAI MCP instructions](https://developers.openai.com/codex/mcp/)
on 25 October 2026.

## Allow access

1. Sign in to Tidy Notebook in the browser if asked. Use the account whose
   notes or tasks you want to connect.
2. On **Allow account access**, check the client identity and where your
   answer goes. The client chooses its own name. A name alone does not prove
   its identity. **Not verified** means the client registers itself. The page
   also warns when your answer goes to an app on this computer.
3. Choose **No access**, **Read** or **Read and write** for Notes and Tasks.
   New apps, including apps marked **Not verified**, start with **Read and
   write** where the app requests it or uses the server default.
   **Read only** gives read access to each requested area. **Everything
   asked** selects the full request. Give access to at least one area to continue.
4. Select **Allow** to give access. Select **Cancel** if you do not want to give
   access.
5. Return to the terminal when the browser finishes. Keep the client running
   until it confirms the connection.

Access covers all your workspaces. Each action still needs the current
rights of your account. You cannot connect a new app while your account is
locked.

## Check the connection

Ask the assistant to list your Tidy Notebook workspaces. The assistant uses
`list_workspaces`. Check that the names match your account.

To give an app more access later, start a new authorization request from
the client. Check the choices for Notes and Tasks before you select **Allow**.

## Page through workspaces

Starting in 0.26.0, `list_workspaces` takes `cursor` and `limit`. MCP lists
default to 20 results per page. A request for more than 50 returns up to 50.
Pass `nextCursor` as `cursor` if the result includes it. The first call needs
no cursor.

Replace `offset` and `nextOffset` with cursors. You can continue an
account-wide `search_notes` cursor from an earlier release with the same
query.

To page through all backlinks, pass `cursor: null` on the first
`list_backlinks` call. Use the returned `nextCursor` as `cursor` to continue.
The older `offset` mode reads the first 100 backlinks.

## If sign-in fails

- If the browser does not open, open the sign-in URL that the client shows.
  Use the same computer as the client so the browser can return to it.
- If access expired or you revoked it, authenticate again. In Claude Code,
  use `/mcp` and the server's authentication action. In Codex, run
  `codex mcp login tidy-notebook`.
- If Codex keeps an old sign-in, run `codex mcp logout tidy-notebook`, then
  log in again. In Claude Code, clear authentication for the server in
  `/mcp`, then authenticate again. To end server access, also
  [revoke the connected app](#revoke-a-connected-app).
- If the Claude Code server name already exists, run `claude mcp list` and
  `claude mcp get tidy-notebook`. Check the address and configuration scope.
  Local and project entries take priority over user entries. Remove a wrong
  entry with `claude mcp remove --scope local tidy-notebook`,
  `claude mcp remove --scope project tidy-notebook`, or
  `claude mcp remove --scope user tidy-notebook`, to match its scope. Then add
  the user entry again if needed.
- In Codex, check an existing entry with `codex mcp get tidy-notebook`. If its
  address is wrong, run `codex mcp remove tidy-notebook`, then add it again.
- If a self-hosted address does not connect, ask the operator to check MCP
  and HTTPS. Use the full `/mcp` address, not the application sign-in page.

Keep passwords, tokens and sign-in callback URLs out of notes and issue
reports. Report the client version and the failed step instead.

## Refresh the tool list after a server update

Server updates keep your OAuth connection. An open session can keep an
earlier tool list. Refresh that list to see new tools.

- In Claude Code, start a new session and check the tools in `/mcp`.
- In Codex CLI, start a new session and check the tools in `/mcp`.
- For a custom connection in ChatGPT, open the connection in Plugins, select
  **Refresh**, and then start a new chat.

For a published ChatGPT or Codex plugin, OpenAI keeps the published definition
of a changed tool until its checks pass. The publisher can check the live
definition in the submission portal.

Keep tool inputs, results and pagination tokens compatible during an update.
Input schemas reject unknown fields. Tool output schemas allow extra fields.
Clients can still cache a released output schema that rejects extra fields.
When that schema is in use, keep returning the fields it accepts. Give an
incompatible change a new tool name and keep the earlier tool available
while clients move to it.

## Choose the access

For Notes, **Read** lets the assistant list your workspaces and notes, read notes
and earlier versions, search, and read backlinks and History. It cannot
change a note.

**Read and write** also lets the assistant create, edit, rename and move
notes, and move them to Trash. It can restore notes and earlier versions,
publish notes, and revoke published links where you are an owner or admin.

Invite people from the Tidy Notebook app. MCP has no access to invitations,
permanent deletion, or settings for accounts, workspaces, members, API keys
or connected apps.

### Publish and share a note

Ask the assistant to publish a specific note. `publish_note` takes its
`workspaceId` and `fileId` and returns a read-only share URL and a
`publicationId`. Anyone with that URL can open the note. Set an expiry time
with `expiresAt`. Create password-protected links in the Tidy Notebook app.
If a connected app sends the old `password` input, the call returns an error
before it creates a link.

On Tidy Notebook cloud, the workspace owner's plan controls publishing.
Standard and Pro allow new links. On Free, publishing returns a message
that the workspace plan does not include publishing. A workspace owner
or admin can still revoke an existing link after a downgrade to Free.

`list_published_links` lists link records in a workspace you own or
administer. It shows link IDs and settings. The share URL appears only when
you create the link. To stop sharing, use `revoke_published_link` with the
workspace and link IDs.

### Read and update one section

Pass `heading` to `read_note` to get the section from that heading to the next
heading of the same or higher level. Give the exact Markdown heading with its
markers, such as `## Tracker`. Use a heading outside a list or quote. To
choose a repeated heading, set `headingOccurrence` to its number in note
order, starting at 1. To continue a large note or section, pass `nextCursor`
as `cursor`. The cursor keeps the same version and selection.

Use `append_to_note` to add whole lines at the end of a note or section. Use
`patch_note` to insert or replace text, replace a section body, or replace a
Markdown table row. Give the note's `workspaceId` and `fileId`, then put
the operations in the `changes` array. For example:

```json
{
  "changes": [
    {
      "operation": "replace_table_row",
      "heading": "## Tracker",
      "firstCell": "T-54",
      "text": "| T-54 | Done |"
    }
  ]
}
```

The first cell must match one data row. Give its exact Markdown text without
the outer spaces or pipe separators. Set `operation` to `replace_section`
with `heading` and `text` to replace the body and any child sections. The
heading stays in place. Use `headingOccurrence` with `append_to_note` or
inside a `patch_note` operation to choose which repeated heading to change.

For each edit, pass the last `version` you read or generate a new UUID as
`requestId`. Reuse the same ID and edit if the answer is lost. If the tool
reports an earlier attempt, read the current note before deciding what to do.
Each accepted edit makes one History version. Concurrent typing can merge into
the result and change the order of text.

To verify the saved text in the same call, pass
`returnText: { "heading": "## Tracker" }`. Pass an empty object to start at
the beginning of the note. The response gives a page in `savedText`. To
continue the page, send its cursor to `read_note`. If the server
cannot return the requested selection, it reports `savedTextError` with the
saved version.

The existing `edit_note` tool, which can replace the whole text, still
refuses a write if the note changed. Rename, move and Move to Trash also
keep this version check. Ask the assistant to read the note again before
it tries a refused change. An edit that starts before a concurrent move to
Trash can bring the note back. Both versions stay in History.

### Open or append to a daily note

Pass `daily: {}` and `workspaceId` to `create_note` to open today's daily
note. If it does not exist, the tool uses your daily note folder, name format
and template to create it. Pass `daily: { "date": "2026-12-04" }` to open
another date. The result includes the file ID and version for `read_note`.

Pass the same daily selector to `append_to_note` with your text and a new
`requestId` UUID. If there is no note for that date, its first History
version contains the filled template and the appended text. Use the same
request ID to retry a lost response, even if the date has changed.

The tools use the time zone saved in your account, or UTC if you have not
saved one. Set `daily.timeZone` to an IANA time zone to choose a different one.

### Use templates, note copies and links

Call `list_notes` with `mode: "templates"` to list notes in your template
folder. To fill a template for a new note, pass its ID as `templateFileId`
to `create_note` with the new `path`. To copy a note, pass `copyFromFileId`
instead. A copy contains the saved text. When the new note is in a different
folder, the tool updates relative links to keep their targets.

Pass `workspaceId` and `path` to `read_note` to open a note by its stored
path or its `/notes/<fileId>` link. For a relative Markdown link such as
`../Reference.md`, also give the source note's path as `fromPath`.

Call `list_notes` with `mode: "attachments"` to list private attachment
names, paths, file IDs and versions. The tool returns metadata.

### Restore a note

To restore earlier text and keep the current note name, use `edit_note`.
Pass `version` for the current version and `restoreVersion` for the earlier
version from `list_note_history`. The restored text becomes a new History
version.

Use `delete_note` with `workspaceId`, `fileId` and the current `version` to
move a note to Trash. It returns the deleted version. You can also find that
version with `list_notes` and `trash: true`. To restore the note, call
`delete_note` with the deleted version and set `action` to `restore`. The
restore returns the file ID and actual path. When the old name is in use,
the note gets a restored name.

If you lose the response, repeat the same call to get its saved result.
Clients can still use `move_note_to_trash` and `edit_note` with
`restoreFromTrash`.

### Work with several notes

Use `list_notes` with a `folder` path to list notes in that folder and its
subfolders. Give an empty string for root notes. You can also filter Trash
by folder. To create a folder, create or move a note to a path in that folder.

Use `create_note`, `move_note` or `delete_note` with one `workspaceId` and
an `items` array of up to 20 notes. When creating notes, give a batch
`requestId` UUID and give `path` and `text` for each item. For move and Trash,
give each note's `fileId` and `version`. To move notes, give a common `folder`
or a `path` in each item. A create, move or Trash batch commits as one change.
If a note changed, read it again before you retry the batch.

Set the batch `action` to `restore` in `delete_note` to restore several
notes. Each restore has a separate result. Retry a lost response with the
same batch input.

## Work with tasks

Task access is separate from note access. With **Read**, the assistant can
use `list_tasks` to read a list, inspect one task or count tasks due today
or earlier. **Read and write** also allows `create_task`, `update_task`,
`complete_task` and `delete_task`. These tools use structured deadlines,
repeats and reminders.

A task created without a workspace goes to your Personal workspace. The
default list is Inbox. For future deadlines, set `list` to `upcoming`.
Use `list: "open"` to read all open tasks. Set `scope` to `all` to read open,
Today, Upcoming or assigned task lists across workspaces. Pass `nextCursor`
as `cursor` with the same options to read more.

Search by title or description with `query`. You can also filter by
`dueFrom`, `dueThrough`, `overdue`, `priority`, `assigneeId` or `sourceKey`.
Dates use `YYYY-MM-DD` and both dates are inclusive. A filter without a list
searches open tasks. Set `assigneeId` to `unassigned` to find tasks without an
assignee. Set `sort` to a choice such as `deadline-asc` or `priority-desc`.

Use `list: "completed"` to read one workspace's completions and their IDs.
Use `mode: "assignees"` to get account IDs, display names, roles and task
time zones for a workspace. If a member has no display name, it is `null`.

For a timed deadline, use `due: { "date": "2030-12-04", "time": "09:00" }`.
The time follows the assignee's account, or yours if you leave the task
unassigned. Use UTC if that account has no saved time zone. Convert from a
different zone before you send the time. For a deadline with no time, give
only the date. The account can add an automatic reminder for a timed
deadline. Find reminders by kind or ID.

A stable `source.key` returns the existing task on a repeated creation from
the same client in the same workspace. You can also give `create_task` a
`requestId` UUID. This makes a retry return the saved result even when you
create a task without a source key. Reuse the same ID and input if you lose
the response.

To change fields, use `update_task` with `workspaceId`, `taskId` and
`command: { "kind": "edit", "fields": { ... } }`. Omit `seenRevision` to edit
the current task. Give the revision from a previous read or write to detect
field conflicts. The result names any fields another write changed first.
Give a `requestId` UUID to retry the same request if you lose the response.
The result includes the saved task. Large descriptions can be omitted from
that result and marked with `descriptionOmitted`.

Use `fields.source` to update `url` or `key`. Set a field to `null` to clear
it, or set `source` to `null` to clear both. A source key is unique to one
app and workspace. Use the app that owns a key to change or clear it. An app
with task write access can still edit the source URL.

Set `command.kind` to `setReminder` and give a `reminder` to add it. The
server generates its ID. Give an existing reminder ID in `command.id` to
replace that reminder. The result gives the new ID. To remove a reminder,
set `command.kind` to `removeReminder` and give its ID.

To reopen a task, use the revision and completion ID from the last completion.

Use `delete_task` with `workspaceId`, `taskId` and the current `seenRevision`
to move a task to Trash. The result includes `trashedAt` and the new revision.
You can also find the task with `list_tasks` and `list: "trash"`. To restore
the task, call `delete_task` with that revision and set `action` to `restore`.
If you lose the response, repeat the same call to get its saved result. If
the tool reports a change, read the task again before you try a new write.

### Change several tasks in one call

Use `create_task`, `update_task`, `complete_task` or `delete_task` with a
workspace ID and an `items` array of up to 20 entries. Each entry takes the
same fields as a single call, with the workspace ID set for the entire batch.
Give a batch `requestId` UUID for create and update. Keep the same request ID
and item order if you retry a lost response.

The tool processes the items in order. Check each result for an error before
using it. An error in one item still allows the other items to run. If the
result is too large, the tool gives each task's saved state and revision and
sets `tasksOmitted` to true to mark the omitted task details.

## Read what changed

Use `list_changes` with `workspaceId` and an ISO date and time in `since`,
such as `2026-12-04T08:00:00+05:30`. The result shows ordered note and task
changes in the areas that the app can read. Set `area` to `notes` or `tasks`
to read one area. For each result, use the file ID and version to read a note,
or the task ID to read a task.

Save `nextCursor`. When `hasMore` is true, pass that cursor on the next call
to get more results. When `hasMore` is false, use the cursor on your next
scheduled check. Use the same workspace and area each time. Leave out both
`since` and `cursor` to get a checkpoint for future changes.

Changes are kept for 90 days. If your cursor expires, get a new checkpoint,
list the current items, and then resume polling from the new cursor.

## Revoke a connected app

1. Select your avatar at the right end of the header, then select **Settings**.
2. Open **API keys and apps**, then find **Connected apps**. Each row shows
   the app's name, client identity, access and last use.
3. Select **Revoke** for the app, then select **Revoke app** to confirm.

The app loses access at once. You can connect it again later. Revoke cannot
remove a copy of a note that the app receives before you revoke access.

A password change or reset also ends every app's access. Disabling or
deleting the account does the same. You can list and revoke connected apps
while your account is locked.
