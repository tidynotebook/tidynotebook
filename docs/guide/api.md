# API keys

Use an API key to let your own program or script read and change your notes, or
only read them.

To connect an AI agent, you do not need a key. See
[Connect an AI agent](mcp.md).

## Make a key

1. Open **Settings**, then **API keys and apps**.
2. Select **Create API key**.
3. Enter the name of your program. In **Access**, choose **Read only** if the
   program does not change anything. Choose when the key expires, and select
   **Create key**.
4. Select **Copy key**, and put the key in a safe place. The app shows it only one
   time.

A key with **Read and change** can do almost everything that you can do, and it
can also delete notes permanently. A key cannot open **Billing**. Keep it like a
password. Do not put it in your source code.

A key cannot change the notes in a folder that you made
[read-only for AI apps](mcp.md#keep-a-folder-read-only-for-agents).

### Read-only keys

A key with **Read only** can read your notes, their history and your to-dos,
search them, and export them. Use it for a backup, a search or a report. It
cannot change anything. If a program tries to, the server refuses with **403**
and the code [`read_only_key`](problems.md#read_only_key).

A read-only key can still read **all** notes of all your workspaces. It can also
read the email address, the name and the role of your account. Keep it as safe
as any other key.

You cannot change the access of a key later. Make a new key, and stop the old
one.

You can have up to 25 keys. You can make an API key only in **Settings**.

## Try the key

Put the key in a variable of your terminal:

```bash
export TIDY_NOTEBOOK_API_KEY="your key"
```

Then list your workspaces:

```bash
API="https://app.tidynotebook.com/api"
AUTH="Authorization: Bearer $TIDY_NOTEBOOK_API_KEY"

curl --fail-with-body -H "$AUTH" "$API/workspaces"
```

If you have your own server, use its address in place of
`https://app.tidynotebook.com`.

The answer has the `workspaceId` of each workspace. Use it to list the notes:

```bash
WORKSPACE="$API/workspaces/your-workspace-id"

curl --fail-with-body -H "$AUTH" \
  "$WORKSPACE/files?limit=10"
```

Each note has a `fileId`. Use it to read the note as Markdown:

```bash
curl --fail-with-body -H "$AUTH" \
  "$WORKSPACE/files/your-file-id/export"
```

To find notes by tag, list the tags, and then list the notes of one tag. The
notes of `recipe/dinner` are also in `recipe`:

```bash
curl --fail-with-body -H "$AUTH" "$WORKSPACE/tags"

curl --fail-with-body -H "$AUTH" --get \
  --data-urlencode "tag=recipe" "$WORKSPACE/tags/notes"
```

Look at `notesToRead` in the answer. It is the number of notes that the answer
leaves out, because the server did not read their tags yet. This is normal
after an update of the server. Your request starts this work, so send it again
after some seconds. Only `0` means that the answer covers all notes.

The lists know at most 200 tags of one note, and `notesToRead` does not count a
note with more. The note itself keeps all.

To rename a tag in all notes, first look at the preview. Then start the rename
with a new `renameId`, and send steps until the `state` is `renamed`:

```bash
curl --fail-with-body -H "$AUTH" --get \
  --data-urlencode "from=recipe" --data-urlencode "to=food" \
  "$WORKSPACE/tags/rename-preview"

curl --fail-with-body -H "$AUTH" -H "Content-Type: application/json" \
  -d '{"renameId":"your-new-uuid","from":"recipe","to":"food"}' \
  "$WORKSPACE/tag-renames"

curl --fail-with-body -H "$AUTH" -H "Content-Type: application/json" \
  -d '{"action":"rename"}' "$WORKSPACE/tag-renames/your-new-uuid/steps"
```

To put the old name back, send `{"action":"undo"}` until the `state` is
`undone`. You can do this for 7 days, see `undoUntil`. Later edits of the notes
stay. A note where a person changed the tag after the rename keeps the new name.
The same can happen after many renames where one name is a part of the other, for
example from `area` to `area2`, and then to `area2/home`.
`/tag-renames/your-new-uuid/notes` lists these notes.

A note stays as it is when its property `tags` has the tag and the old or the
new name has only one character. Change the tag in that note yourself.

A workspace keeps at most 10 renames that can be undone. When a newer rename
changed the same tag again, undo the newer one first. A rename starts only when
the owner has room for `storageBytes` of the preview.

In a full storage, an undo can use as many bytes as its rename used. When the
notes are much larger now, the answer has the code `tag_rename_storage`. Free
some storage, and send the step again.

If you get **401**, the key is wrong or too old, or API keys cannot do this. If
you get **403**, your role in the workspace does not permit this, or the key can
only read. The `code` in the answer tells you which one.

## Add a line to a note

One request adds a line to your daily note of today:

```bash
curl --fail-with-body -H "$AUTH" -H "Content-Type: application/json" \
  -d '{"text":"- Buy milk"}' "$WORKSPACE/daily-note/append"
```

If the note is not there yet, the request makes it. It uses the folder, the name
and the template of your [daily notes](daily-notes.md). You do not need to read
the note first, so an app on your phone that can send a web request can do this
too.

To add the line to another note, use the `fileId` of that note:

```bash
curl --fail-with-body -H "$AUTH" -H "Content-Type: application/json" \
  -d '{"text":"- Buy milk","heading":"## Shopping"}' \
  "$WORKSPACE/files/your-file-id/append"
```

Only `text` is necessary. These fields work in both requests:

- **`heading`** puts the line at the end of one section. Write the complete line
  of the heading. If the note does not have this heading one time, nothing is
  saved. For a heading that is there more than one time, add its number as
  `headingOccurrence`.
- **`mutationId`** is a new UUID that you make. If you get no answer, send the
  same request again. The server then adds the line only one time.

These fields are only for the daily note:

- **`date`** is another day, such as `2030-01-31`.
- **`timeZone`** decides which day is today, such as `Asia/Kolkata`. If you leave
  it out, the server uses the time zone of your account, and UTC if your account
  has none.

A line goes after all that the note has at that moment. If two programs add a
line at the same time, the note keeps both, also when the first one makes the
daily note. If the folder is read-only for apps, you get the error **403** with
the code `read_only_folder`, and nothing is saved.

Each request makes a version in the history of the note, with your name. Each
version uses storage for the whole text of the note, so a program that writes
often needs short notes. Use the daily note, or a new note for each week. When a
note has 1 MB of text, you get the error **422** with the code
`unrenderable_note`, and nothing is saved.

## Add and change notes

A program sends a note as plain Markdown. This Python program adds a note,
changes it, makes a task, and moves the note to Trash. It needs no packages.
Save it as `notes.py`, and run it with `python3 notes.py`:

```python
import json
import os
import urllib.error
import urllib.request
import uuid

API = "https://app.tidynotebook.com/api"
KEY = os.environ["TIDY_NOTEBOOK_API_KEY"]


class Refused(Exception):
    def __init__(self, problem):
        super().__init__(f"{problem['code']}: {problem.get('detail')}")
        self.code = problem["code"]


def call(method, path, body=None, version=None):
    headers = {"Authorization": f"Bearer {KEY}", "User-Agent": "notes.py"}
    if body is not None:
        headers["Content-Type"] = "application/json"
        body = json.dumps(body).encode()
    if version is not None:
        headers["If-Match"] = f'"{version}"'
    request = urllib.request.Request(API + path, body, headers, method=method)
    try:
        with urllib.request.urlopen(request) as answer:
            return json.load(answer)
    except urllib.error.HTTPError as error:
        raise Refused(json.load(error)) from None


def new_id():
    return str(uuid.uuid4())


def change():
    return {"mutationId": new_id(), "revisionId": new_id(), "deviceId": "notes.py"}


workspace_id = call("GET", "/workspaces")["workspaces"][0]["workspaceId"]
workspace = f"/workspaces/{workspace_id}"

# Add a note.
file_id = new_id()
note = f"{workspace}/files/{file_id}"
call(
    "POST",
    f"{workspace}/files",
    {**change(), "fileId": file_id, "path": "Ideas/My idea.md", "text": "# My idea\n"},
)

# Read the note, and add a line at the end. If somebody changed the note in
# the meantime, read it again and repeat the change.
while True:
    file = call("GET", f"{note}?content=text")
    text = file["head"]["text"] + "\nA new line.\n"
    try:
        call("PUT", note, {**change(), "text": text}, version=file["headRevisionId"])
        break
    except Refused as refused:
        if refused.code != "stale_head":
            raise

# Make a task.
call(
    "POST",
    f"{workspace}/tasks",
    {
        "mutationId": new_id(),
        "deviceId": "notes.py",
        "id": new_id(),
        "occurrenceId": new_id(),
        "position": "z",
        "title": "Read my idea again",
        "due": {"date": "2030-01-31"},
    },
)

# Move the note to Trash.
file = call("GET", f"{note}?content=text")
call("DELETE", note, change(), version=file["headRevisionId"])
```

- **To change a note,** send its whole new text. The server compares it with the
  version in `If-Match` and saves only the parts that differ. Thus, words that
  another device wrote offline stay in the note.
- **If somebody changed the note after you read it,** you get the error **412**
  with the code `stale_head`, and nothing is saved. Read the note again and
  repeat your change, as the program does.
- **If you get no answer,** send exactly the same request again, with the same
  `mutationId` and `If-Match`. The server saves the change only one time.
- **To rename or move a note,** send `path` in place of `text`.
- **Do not write a large note again and again.** A note keeps each change in its
  history. For example, a table of 300 rows that changes completely adds about
  19 KB each time. After about 430 such changes the note is full, and then
  people cannot write in it. [Add only the new lines](#add-a-line-to-a-note),
  or make a new note for each day or each run.
- **A note can have 1 MB of text.** This is 1,048,576 bytes, and a letter such as
  `é` has 2 bytes. A complete request can also have 1,048,576 bytes, so the
  largest text is a little smaller. The owner of a server can
  [change the limit of a request](configuration.md#requests).
- **If a folder is read-only for AI apps,** a program cannot change its notes. You
  get the error **403** with the code `read_only_folder`.

## Add many notes

To add many notes at the same time, import a zip file. The commands below use
the variables from [Try the key](#try-the-key).

1. Make a zip file of a folder with notes:

   ```bash
   zip -r notes.zip "My notes"
   ```

2. Tell the server the size of the file:

   ```bash
   SIZE=$(wc -c < notes.zip)
   curl --fail-with-body -H "$AUTH" \
     -H "Content-Type: application/json" \
     -d "{\"size\": $SIZE}" "$WORKSPACE/imports"
   ```

   The answer has an `importId`.

3. Send the file, and then complete the import:

   ```bash
   IMPORT="$WORKSPACE/imports/your-import-id"

   curl --fail-with-body -H "$AUTH" -X PUT \
     -H "Content-Type: application/octet-stream" \
     --data-binary @notes.zip "$IMPORT/parts/1"

   curl --fail-with-body -H "$AUTH" \
     -X POST "$IMPORT/complete"
   ```

   The answer tells you how many notes came in. The notes are now in the app.

The answer in step 2 also has `partBytes`. If your zip file is larger than that,
cut it into parts of that size and send them as `parts/1`, `parts/2` and so on.

An import only adds notes. If a note with the same name is already in that
folder, the import stops.

## Stop a key

1. Open **Settings**, then **API keys and apps**.
2. Select **Revoke** beside the key, then **Revoke key**.

The key stops immediately. If you change your password with **Forgot password**,
all your keys stop.

## Write your program

The [API reference](../../packages/api-contract/openapi.yaml) lists each request
that you can send. These rules apply to all of them:

- **Long lists:** if the answer has a `nextCursor`, send it as `cursor` in the
  next request to get more. Keep the other options the same. `null` means that
  you have the full list.
- **Requests that you send again:** when you write, you send an ID that you make.
  If you do not get an answer, send the same request with the same ID. The server
  does the work only one time.
- **Changes by other people:** when you change something, you send the version
  that you read, in `expectedHead` for a note and `seenRevision` for a task. If
  somebody changed a note after that, you get the error `stale_head`. Read it
  again and repeat your change. For a task, the result depends on the request:
  - An edit saves the fields that nobody else changed. It names the other fields
    in `conflicts`.
  - A move to Trash or a restore with `requireCurrentRevision` gives the result
    `stale_revision` and changes nothing.
  - A completion uses `occurrenceId`, and it accepts an old `seenRevision`. If
    that occurrence is not open now, the result is `unchanged`.
  - A completion that moves a task to its next date opens its steps again. This
    counts as a change of `description`. So use the `revision` of the answer for
    your next edit.
- **New changes:** `listWorkspaceChanges` gives you what changed since your last
  request. Keep its cursor. A cursor stops after 90 days, and then you get the
  error `410`.
- **Errors:** each error has a `code` that your program can check. See
  [API errors](problems.md).
