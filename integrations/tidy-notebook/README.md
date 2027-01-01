# Tidy Notebook

Connect your Tidy Notebook account to work with your notes and tasks. Search notes, read earlier versions, create notes, edit sections, and recover notes from Trash. Find tasks, add them with due dates, repeats and reminders, and change, complete or reopen them. See what changed in a workspace. Sign in with Tidy Notebook and choose what the connection can read or change. Workspace access follows your account permissions. Publishing is available on some plans. When your plan includes it, workspace owners and admins with Notes write access can list published links and revoke them. Create links, which need a password, and send workspace invitations in the Tidy Notebook app. You can remove the connection in Tidy Notebook Settings.

## Examples

- "Find my notes about a project and summarize the decisions."
- "Save these meeting notes in Tidy Notebook."
- "Show my tasks that are due today."

## What the plugin runs and sends

- It has one skill, as plain text, and one connection to the Tidy Notebook server at https://mcp.tidynotebook.com/mcp.
- It runs no program on your computer and downloads none.
- Each tool call sends its input to this server, for example a search text or the text of a note. The server uses only the access that you allow at the sign-in.
- The hosted service records usage events. The event of a tool call has the name of the tool and its result: `ok`, `refused` or `failed`. An event can also say that a note or a task was made or changed through a connected app. An event has no text and no title. For a new task, it also says if the task has a due date and an assignee. A code replaces your account. To stop the events, turn off **Send usage analytics** in **Settings**, **Profile**.
- Tidy Notebook can send the reminder of a task to the channels that you set up in the app, for example Slack or Discord.

[Guide](https://docs.tidynotebook.com/mcp/) | [Support](https://docs.tidynotebook.com/troubleshooting/) | [Privacy](https://tidynotebook.com/privacy) | [Terms](https://tidynotebook.com/terms)
