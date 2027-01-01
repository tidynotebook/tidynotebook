# What an agent can do

See each tool that an AI agent can use after you [connect it](mcp.md).

You do not need to know the names of the tools. Tell the agent what you want, for
example:

- "Find my notes about the kitchen."
- "Add a task to call the plumber tomorrow at 9:00."
- "Add a summary of this talk to today's daily note."

## Tools

An agent sees all the tools. Which of them it can use depends on the access that
you chose for it. An agent with **Read and write** can also use all the tools of
**Read**.

<!-- generated:mcp-tools:start -->

### With read access to notes

- `list_workspaces`: list your workspaces.
- `list_notes`: list notes, the notes of one tag, templates, pictures, or what is in Trash.
- `read_note`: read a note, one section of it, or an older version.
- `search_notes`: find notes by name or by text.
- `list_tags`: list the tags in your notes, with the number of notes of each.
- `list_backlinks`: list the notes that link to a note.
- `list_note_history`: list the older versions of a note.
- `read_notes`: read many notes or sections at one time, or only the headings.
- `list_published_links`: list your published links.

### With read and write access to notes

- `create_note`: make a note, a copy, a note from a template, or a daily note.
- `edit_note`: change a note, or restore an older version.
- `move_note`: move a note or change its name.
- `move_note_to_trash`: move a note to Trash.
- `delete_note`: move notes to Trash, or restore them.
- `append_to_note`: add text at the end of a note or a section.
- `patch_note`: make many small changes to a note at one time.
- `revoke_published_link`: stop a published link.

### With read access to tasks

- `list_tasks`: list or find tasks.

### With read and write access to tasks

- `create_task`: add a task, with a date, a repeat and reminders.
- `update_task`: change a task or its reminders.
- `complete_task`: complete a task, or open it again.
- `delete_task`: move a task to Trash, or restore it.

### With access to notes or tasks

- `list_changes`: list what changed in notes and tasks.

<!-- generated:mcp-tools:end -->

## Good to know

- An agent cannot change notes in a folder that you made
  [read-only for agents](mcp.md#keep-a-folder-read-only-for-agents).
- Your role in a workspace also counts. An agent cannot change notes in a
  workspace where you can only read.
- To work with published links, you must be the owner or an admin of the
  workspace. On Tidy Notebook cloud, you also need a plan that includes
  publishing. An agent cannot publish a note, because each link needs a password
  and an agent cannot set one. Publish the note in the app.
- An agent can work on up to 20 notes or tasks at one time.
- If a note changed after the agent read it, the app can refuse the edit. Ask the
  agent to read the note again.

If you write your own MCP client, ask the server for the list of tools. The
answer has the inputs of each tool.
