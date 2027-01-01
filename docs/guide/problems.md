# API errors

Find out what an error from the API means, and what to do. Each error has a code
that never changes, so that your program can use it.

## Read an error

An error from the API looks like this:

```json
{
  "code": "not_found",
  "status": 404,
  "title": "The requested resource does not exist.",
  "detail": "No such note.",
  "requestId": "abc123"
}
```

- `code` is the name of the error. It never changes, so use this in your program.
- `status` is the HTTP status.
- `title` says what the error means. `detail` says what went wrong this time.
- `requestId` helps the administrator find your request in the log of the server.
- `type` is a link to the error on this page. Show it to a person, but do not use
  it in your program.

The format is the standard [RFC 9457](https://www.rfc-editor.org/rfc/rfc9457),
with the type `application/problem+json`.

Each error below has the text of its `title`, and then what you can do.

## Requests and keys

### `invalid_request`

The request did not match the contract.

Read `detail`. It names the field that is not correct. Compare your request with
the [API reference](../../packages/api-contract/openapi.yaml).

### `unauthenticated`

The request carries no usable session or token.

Send your [API key](api.md) again. If it is too old or revoked, make a new one.

Some requests about accounts and the server need a signed-in person and take no key.
Do these in **Settings**.

### `forbidden`

The actor may not perform this operation.

Your role in the workspace does not permit this. Ask the owner or an admin of
the workspace.

### `not_found`

The requested resource does not exist.

Check the ID. You also get this error for things that your account cannot open.

### `route_not_found`

No operation serves this method and path.

Check the address and the method, such as `GET` or `POST`.

### `rate_limited`

Too many attempts were made in a short time.

Wait. Then send the request again, and send fewer requests.

### `payload_too_large`

The request body is larger than the configured limit.

Send less data in one request.

### `unsupported_media_type`

The request media type is not supported.

Check the `Content-Type` header.

### `request_timeout`

The request body stopped before it was complete.

Send the request again.

### `precondition_required`

The operation needs a precondition.

Send the version that you read. The API reference names the field or the header.

### `mutation_reused`

That mutation identity was already used for another operation.

Make a new ID for each new change. Use an ID again only to repeat the same
request.

### `origin_required`

A cookie authenticated write must name the configured origin.

### `host_not_allowed`

The Host header is not served by this deployment.

Use the public address of the server.

### `edge_proof_required`

This deployment answers only through its configured edge.

Use the public address of the server.

### `read_only_key`

This API key can only read.

The key can read notes, to-dos and the email address, name and role of the
account, and it can export the notes. It cannot change anything, and it cannot
read your keys, sessions or connected apps. To change notes,
[make a key](api.md#make-a-key) with **Read and change**.

## Notes and files

### `read_only_folder`

An app can only read this folder.

A person marked the folder. Connected apps and API keys, also in your own
script, cannot change, move, delete, restore or publish its files. Nothing of
the request was saved. A person can remove the mark in the application. See
[Keep a folder read-only for agents](mcp.md#keep-a-folder-read-only-for-agents).

### `read_only_folder_limit`

The workspace has too many marked folders.

A workspace can have 100 marks that people set. A mark that followed a note to
a new folder does not count, but it counts after you remove the mark that it
followed. Remove the marks that you do not need, until fewer than 100 are left.
Then mark the folder again.

### `stale_head`

The accepted head of a file has moved on.

The note changed after you read it. Read it again, and repeat your change.

### `path_conflict`

Another live file already holds that path.

Choose a different name or folder.

### `invalid_path`

The path does not follow the workspace path rules.

Choose a different name. `detail` tells you what is not correct.

### `invalid_content`

The submitted content is not valid.

### `heading_not_found`

The note does not name this section one time.

Give `heading` as the complete line, such as `## Log`. If the note has the same
line more than one time, give `headingOccurrence` too. Nothing was saved.

### `unrenderable_note`

The note cannot be read as Markdown.

### `purged`

The file was permanently deleted and cannot be written again.

Make a new note.

### `too_many_files`

The change rewrites more files than one request may hold.

Change fewer files in one request.

### `invalid_graph`

The submitted revisions are not a valid change.

### `unseen_work`

The deletion would hide text that this device has not seen.

Get the newest version of the note first. Then delete it.

### `in_trash`

The note is in Trash, so it takes no new text.

Keep your text. Restore the note first, then save the text again.

### `snapshot_required`

The snapshot expired or the cursor predates the retained window. Start a fresh
snapshot.

Your cursor is too old. Read the full list again, and use the new cursor.

### `history_replaced`

The server no longer has the history of this cursor.

The server was restored from a backup, and your cursor is newer than that
backup. Read the full list again, and use the new cursor. Keep the changes that
you did not send.

## Sync

### `sync_protocol_unsupported`

This deployment does not serve the sync protocol version of the caller.

Update the app or the server.

### `epoch_mismatch`

The note holds another generation of its document.

Load the note again.

### `document_malformed`

The document work of the save is not readable.

### `document_dependency_missing`

The document work names work that the document does not hold.

### `document_unsupported`

The document work writes something other than the text of the note.

### `document_too_large`

The document work passes a bound of the workspace.

Make the note into smaller notes.

### `document_too_complex`

The note has too many changes to join in one save. Send the saves one at a time, or keep the text as a new note.

### `notices_unavailable`

This deployment does not open the notice stream now.

Try again later. Saves still work.

## Workspaces and members

### `workspace_deleted`

The workspace was deleted.

You deleted this workspace, so the app cannot make it again. Make a new one.

### `workspace_id_taken`

This workspace ID cannot be used.

Leave out the ID. The server then makes one.

### `last_workspace`

Keep at least one workspace in which you can write.

Make another workspace first. Then delete or leave this one. A workspace in
which you are a **Viewer** is not sufficient when you delete a workspace.

### `workspace_limit`

Your plan has no room for another workspace. Use an existing workspace or change
plans.

### `member_limit`

The workspace member limit would be exceeded.

Remove a member or an open invitation, or ask the owner to change the plan.

### `collaboration_off`

The owner of this workspace cannot add members now.

The plan of the owner must include sharing.

### `workspace_collaboration_off`

This workspace is read-only for members. The owner can restore editing with a
plan that includes collaboration.

## Storage and plans

### `quota_exceeded`

The account has no room left for new content.

Empty Trash, delete old files, or change your plan.

### `managed_quota_exceeded`

The workspace is out of storage. Ask the owner to free space or change plans,
then retry.

### `download_limit`

A limit of this month stops this download.

Wait for the next month, or ask the administrator.

### `publishing_off`

Your plan does not include publishing. Change plans to publish notes.

### `reminder_service_off`

Your plan supports browser notifications. Change plans to use other reminder
services.

### `api_key_limit`

The account keeps as many API keys as it may.

Revoke a key that you do not use.

### `tag_rename_open`

Another rename of a tag is not complete in this workspace.

Go on with that rename or undo it. Then start the new one.

### `tag_rename_limit`

This workspace has as many renames of tags to undo as it may.

A rename leaves this list seven days after it ended. Undo one that you do not
need, or start the new one later.

### `tag_rename_newer`

A newer rename changed the same tag in the same notes.

Undo the newer rename first. Then undo this one.

### `tag_rename_storage`

The storage is full, and this undo needs more than its rename used.

The notes are much larger now than at the time of the rename. Free some storage,
or get more. Then go on with the undo. The notes that have the old tag again
keep it.

### `tags_unread`

The server did not read the tags of each note yet.

This is normal after an update of the server. Wait some seconds, and send the
request again.

### `theme_limit`

The account keeps as many imported themes as it may.

Remove a theme that you do not use.

### `controls_changed`

The controls of the account changed.

Load the account again, and repeat the change.

## Import and export

### `archive_invalid`

The file is not a zip archive that this server can read.

Make the zip file again.

### `archive_too_large`

The files of the archive are larger than one import can take.

Make smaller zip files, and import each one.

### `archive_too_many_files`

The archive holds more files than one import can take.

Make smaller zip files, and import each one.

### `archive_job_running`

An import or an export of this account runs now.

Wait until it is ready.

### `archive_jobs_busy`

The server runs as many imports and exports as it can now.

Try again in some minutes.

### `import_incomplete`

The import stopped before every file came in.

Look in the workspace to see which files are there. Then import the other files.

### `import_commit_unknown`

The import result could not be confirmed.

Look in the workspace before you import again. The files are possibly there.

### `export_too_large`

The workspace holds more than one zip archive can take.

### `export_part_changed`

The export part changed. Download this part again.

## Published links

### `published_link_unavailable`

This link is not available.

The link expired, somebody stopped it, it has no password, or it is not correct.
Ask for a new link.

## Accounts and sign-up

### `account_exists`

An account already signs in with this address.

Sign in, or select **Forgot password**.

### `mailbox_taken`

An account already uses another address of the same inbox.

Sign in with the other address.

### `account_locked`

The account is locked.

You can still export your notes and open billing. On your own server, ask the
administrator.

### `account_unavailable`

This account cannot sign in.

Ask the administrator.

### `address_unverified`

The address of this account is not proved yet.

Open the link in the email that you got.

### `verification_invalid`

This verification link is not valid.

Sign up again to get a new link.

### `verification_password_required`

Choose a password to finish the account.

### `invitation_invalid`

This invitation is not valid.

Ask for a new invitation.

### `invitation_used`

This invitation was used already.

Sign in to open your account.

### `registration_closed`

This installation takes new accounts by invitation.

Ask the administrator for an invitation.

### `sign_ups_paused`

The server cannot send sign-up messages now.

Continue with Google if the sign-up page offers it, or try again later.

### `human_check_failed`

The Turnstile check of this sign-up did not pass.

Load the page again, and try one more time.

### `proof_invalid`

The proof of work of this sign-up does not count.

Load the page again, and try one more time.

### `password_breached`

This password is in a list of leaked passwords.

Choose a different password.

### `consent_required`

The current legal documents need consent.

Read and accept the documents in the app.

### `provider_account_not_linked`

An account uses this address, but the sign-in provider cannot sign in to it.

Sign in with your email address and password.

### `provider_address_unverified`

The sign-in provider did not confirm this email address.

Confirm your address at the sign-in provider first.

### `oauth_request_invalid`

This access request is not valid. Go back to the client and connect again.

## Administration

### `last_administrator`

The installation keeps at least one enabled administrator.

Make another account an administrator first.

### `setup_code_invalid`

The setup code is not correct.

Copy the code again. See [Self-hosting](self-hosting.md).

### `setting_locked`

The server environment sets this setting.

Change it in the environment of the server. See
[Configuration](configuration.md).

### `setting_required`

Open registration needs this setting.

`detail` names the setting.

### `open_registration_unavailable`

The installation lacks a part that open registration needs.

`detail` names the part.

### `legal_document_unfinished`

The text still holds a blank of the template.

Fill each blank in the text, and save again.

### `mail_failed`

The mail server did not take the message.

Check the settings of the mail server, and send a test.

### `mail_password_required`

A user name of the mail server needs its password.

### `scheduled_removal_disabled`

This installation has stopped scheduled account removal.

### `operator_off`

This installation serves no operator API.

### `hosted_plan_writer_fenced`

The hosted plan writer epoch is no longer valid.

## Server problems

### `internal_error`

The service failed to complete the request.

Try again. If it occurs again, give the `requestId` to the administrator.

### `invalid_response`

The service produced a response outside the contract.

This is an error in the server. Give the `requestId` to the administrator.

### `not_ready`

The service cannot accept traffic yet.

Try again in a minute.

### `shutting_down`

The service is stopping and accepts no new traffic.

Try again in a minute.

### `storage_unavailable`

Storage is temporarily unavailable.

Try again in a minute.

### `storage_busy`

The object store takes no more writes this month.

Ask the administrator.

### `storage_full`

The server has no room for this file now.

Ask the administrator to make space.
