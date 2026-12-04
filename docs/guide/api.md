# API keys and programs

This page is for the person who connects a program to their own account.

A key lets a program use your account without your password. You make the key
in Settings, and you give it to the program.

## Create a key

1. Select your avatar at the right end of the header, then select **Settings**.
2. Open **API keys and apps**. Under **API keys**, select **Create API key**.
3. In **Program name**, type a name for the program. Use one key for each
   program.
4. In **Expires after**, choose when the key stops.
5. Select **Create key**, then select **Copy key**.
6. Store the key in a secret store, then select **Done**. You can only read
   the key before you leave this section.

An account holds up to 25 keys.

A key has all the current access of your account. It can read, change, and
permanently delete your notes. The key of an administrator can also manage the
installation. Workspace access still follows the rights of your account.

Keep a key as safe as its password. Do not share it. Do not store it in source
code.

## Make your first request

Use the address where you sign in to Tidy Notebook. The cloud address is
`https://app.tidynotebook.com`. Use HTTPS to send the key over a network.
The API reads the key from the `Authorization: Bearer <key>` header.

In Bash, set the address and paste your key at the hidden prompt. This
example uses `curl` to list your workspaces.

```bash
NOTES_URL=https://app.tidynotebook.com
read -rsp 'API key: ' NOTES_API_KEY
printf '\n'
printf 'Authorization: Bearer %s\n' "$NOTES_API_KEY" |
  curl --silent --show-error --fail-with-body --header @- \
    "$NOTES_URL/api/workspaces"
```

The JSON response has a `workspaces` array. Copy the `workspaceId` of a
workspace from that array to list its files.

```bash
read -rp 'Workspace ID: ' NOTES_WORKSPACE_ID
printf 'Authorization: Bearer %s\n' "$NOTES_API_KEY" |
  curl --silent --show-error --fail-with-body --header @- \
    "$NOTES_URL/api/workspaces/$NOTES_WORKSPACE_ID/files?limit=10"
unset NOTES_API_KEY
```

If the response status is 401, check the address, the header and the key's
expiry. If it is 403, check your rights in the workspace.

The [API reference](../../packages/api-contract/openapi.yaml) lists the
operations, their access rules, and the request and response fields.

## List workspaces

Starting in 0.26.0, `GET /api/workspaces` returns one page. Without query
parameters, the server returns the first 100 workspaces. Set `limit` to a
number from 1 to 500 to change the page size. Pass the returned `nextCursor`
as `cursor` to get the next page. A `null` cursor marks the last page. Treat the
cursor as an opaque string.

Update programs that used one request to get every workspace. For MCP clients,
see [Page through workspaces](mcp.md#page-through-workspaces).

## Filter workspace files

Use `kind=note` or `kind=attachment` with `listFiles` or `listDeletedFiles`
to select the type of file before pagination. Keep the same filter when you
pass `nextCursor` as `cursor`.

## Move a task or note to Trash

Use `trashTask` and `restoreTask` to move a task to and from Trash. Set
`requireCurrentRevision` to `true` and give the revision you read in
`seenRevision` to make the write conditional. If the revision changes, the
result has `kind: "refused"` and `reason: "stale_revision"`. Read the current
task and use a new mutation ID if you still want to make the change.

Use `deleteFile` to move a note to Trash and `restoreFile` to bring it back.
For a conditional restore, give the deleted revision as `expectedHead`.
You can omit `clientTime` to use the server time. Repeat the same request
with the same mutation ID to get the saved result after a lost response.

Use `commitChangeset` to create, move or trash multiple notes in one
transaction. Set `strictHeads` to true to refuse the whole change when a head
differs from its entry in `expectedHeads`. The live file and Trash lists
accept a `folder` path. An empty path selects the root.

## Update tasks

Use `updateTask` with `command.kind` set to `edit` and give the changes in
`command.fields`. Leave out `seenRevision` to edit the current task. Give it
to report fields changed since the client read the task. `source` can contain
`url` or `key`. Set either field to `null` to clear it, or set `source` to
`null` to clear both. The server keeps the source client identity.

Use `command.kind` set to `setReminder` and give `command.reminder` with
`kind` and the time fields for that kind. The server uses the mutation ID as
the new reminder ID. Give an existing reminder ID in `command.id` to replace
the reminder. The result includes the saved task and its reminders. Repeat
the same request and mutation ID after a lost response.

Use `mutateTasks` for up to 20 task changes in one workspace. Each item names
the single operation and gives its body and any required task ID. The API
processes the items in order and returns a result or error for each item.
Reuse the same mutation ID and body to retry an item.

## Find tasks and assignees

Use `listTasks` with `list=open` for open tasks, or supply filters such as
`query`, `dueFrom`, `dueThrough`, `overdue`, `priority`, `assigneeId` or
`sourceKey`. Filters apply before pagination. They search open tasks when
`list` is absent. To page, send `nextCursor` as `cursor` with the same
workspace, scope, filters and sort.

Use `listCompletions` to read saved completions for one workspace. Use
`listTaskAssignees` to find account IDs and task time zones. That endpoint
returns current members and uses `nextAfterAccountId` to page.

## Read workspace changes

Use `listWorkspaceChanges` to read ordered note and task change summaries.
Send an ISO timestamp with a time zone as `since`, or continue a previous
read with `cursor`. Supply `area=notes` or `area=tasks` to select one area.
With neither `since` nor `cursor`, the API gives a checkpoint for future
changes.

Use `nextCursor` with the same workspace and area for the next page or poll.
If a cursor is older than the retained change history, the response is 410.
Take a new checkpoint, list the current state, and poll from that checkpoint.

## Read a saved note version

Use `getFile` with `content=text` for the current saved text. Use
`getRevision` with the returned revision ID to read the same text after
the note changes. For a section or a page of text, see the MCP guide.

[Read and update one section](mcp.md#read-and-update-one-section)

## Revoke or replace a key

Under **API keys**, each row shows the name, when the key expires, and when the
program last used it.

To stop a key, select **Revoke**, then select **Revoke key**. Access stops at
once.

To replace a key:

1. Create a new key.
2. Change the secret in the program.
3. Revoke the old key.

## When a key stops working

- A password change or reset revokes all keys.
- Disabling or deleting an account also revokes its keys. Enabling an account
  again does not bring its keys back.
- A locked account can list and revoke keys. It cannot create a key, and it
  cannot use a key to change notes.
