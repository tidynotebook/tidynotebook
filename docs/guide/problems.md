# API problem types

When the API refuses a request, it answers with a problem body of
[RFC 9457](https://www.rfc-editor.org/rfc/rfc9457) and the media type
`application/problem+json`. This page lists every problem code, for the
program that reads that body.

## Read a problem

- **`code`** is the stable code of the problem. A program branches on this
  member. A code is never used again for another problem.
- **`type`** is the address of the code on this page, for example
  `https://docs.tidynotebook.com/problems/#not_found`. Show it to a person, but
  do not compare it: use `code`.
- **`title`** is a short summary of the problem type. **`detail`** describes
  this one refusal, and **`status`** repeats the HTTP status.
- **`requestId`** names the request in the server log. Give it when you ask
  for help.

## Codes

### `account_exists`

An account already signs in with this address.

### `account_locked`

The account is locked.

### `account_unavailable`

This account cannot sign in.

### `address_unverified`

The address of this account is not proved yet.

### `api_key_limit`

The account keeps as many API keys as it may.

### `archive_invalid`

The file is not a zip archive that this server can read.

### `archive_job_running`

An import or an export of this account runs now.

### `archive_jobs_busy`

The server runs as many imports and exports as it can now.

### `archive_too_large`

The files of the archive are larger than one import can take.

### `archive_too_many_files`

The archive holds more files than one import can take.

### `collaboration_off`

The owner of this workspace cannot add members now.

### `consent_required`

The current legal documents need consent.

### `controls_changed`

The controls of the account changed.

### `document_dependency_missing`

The document work names work that the document does not hold.

### `document_malformed`

The document work of the save is not readable.

### `document_too_large`

The document work passes a bound of the workspace.

### `document_unsupported`

The document work writes something other than the text of the note.

### `download_limit`

A limit of this month stops this download.

### `edge_proof_required`

This deployment answers only through its configured edge.

### `epoch_mismatch`

The note holds another generation of its document.

### `export_part_changed`

The export part changed. Download this part again.

### `export_too_large`

The workspace holds more than one zip archive can take.

### `forbidden`

The actor may not perform this operation.

### `host_not_allowed`

The Host header is not served by this deployment.

### `hosted_plan_writer_fenced`

The hosted plan writer epoch is no longer valid.

### `human_check_failed`

The Turnstile check of this sign-up did not pass.

### `import_commit_unknown`

The import result could not be confirmed.

### `import_incomplete`

The import stopped before every file came in.

### `internal_error`

The service failed to complete the request.

### `invalid_content`

The submitted content is not valid.

### `invalid_graph`

The submitted revisions are not a valid change.

### `invalid_path`

The path does not follow the workspace path rules.

### `invalid_request`

The request did not match the contract.

### `invalid_response`

The service produced a response outside the contract.

### `invitation_invalid`

This invitation is not valid.

### `last_administrator`

The installation keeps at least one enabled administrator.

### `last_workspace`

Keep at least one workspace.

### `legal_document_unfinished`

The text still holds a blank of the template.

### `mail_failed`

The mail server did not take the message.

### `mail_password_required`

A user name of the mail server needs its password.

### `mailbox_taken`

An account already uses another address of the same inbox.

### `managed_quota_exceeded`

The workspace is out of storage. Ask the owner to free space or change plans, then retry.

### `member_limit`

The workspace member limit would be exceeded.

### `mutation_reused`

That mutation identity was already used for another operation.

### `not_found`

The requested resource does not exist.

### `not_ready`

The service cannot accept traffic yet.

### `notices_unavailable`

This deployment does not open the notice stream now.

### `oauth_request_invalid`

This access request is not valid. Go back to the client and connect again.

### `open_registration_unavailable`

The installation lacks a part that open registration needs.

### `operator_off`

This installation serves no operator API.

### `origin_required`

A cookie authenticated write must name the configured origin.

### `password_breached`

This password is in a list of leaked passwords.

### `path_conflict`

Another live file already holds that path.

### `payload_too_large`

The request body is larger than the configured limit.

### `precondition_required`

The operation needs a precondition.

### `proof_invalid`

The proof of work of this sign-up does not count.

### `provider_account_not_linked`

An account uses this address, but the sign-in provider cannot sign in to it.

### `provider_address_unverified`

The sign-in provider did not confirm this email address.

### `published_link_unavailable`

This link is not available.

### `publishing_off`

Your plan does not include publishing. Change plans to publish notes.

### `purged`

The file was permanently deleted and cannot be written again.

### `quota_exceeded`

The account has no room left for new content.

### `rate_limited`

Too many attempts were made in a short time.

### `registration_closed`

This installation takes new accounts by invitation.

### `reminder_service_off`

Your plan supports browser notifications. Change plans to use other reminder services.

### `request_timeout`

The request body stopped before it was complete.

### `route_not_found`

No operation serves this method and path.

### `scheduled_removal_disabled`

This installation has stopped scheduled account removal.

### `setting_locked`

The server environment sets this setting.

### `setting_required`

Open registration needs this setting.

### `setup_code_invalid`

The setup code is not correct.

### `shutting_down`

The service is stopping and accepts no new traffic.

### `sign_ups_paused`

The sign-up messages of this day are used.

### `snapshot_required`

The snapshot expired or the cursor predates the retained window. Start a fresh snapshot.

### `stale_head`

The accepted head of a file has moved on.

### `storage_busy`

The object store takes no more writes this month.

### `storage_full`

The server has no room for this file now.

### `storage_unavailable`

Storage is temporarily unavailable.

### `sync_protocol_unsupported`

This deployment does not serve the sync protocol version of the caller.

### `theme_limit`

The account keeps as many imported themes as it may.

### `too_many_files`

The change rewrites more files than one request may hold.

### `unauthenticated`

The request carries no usable session or token.

### `unrenderable_note`

The note cannot be read as Markdown.

### `unseen_work`

The deletion would hide text that this device has not seen.

### `unsupported_media_type`

The request media type is not supported.

### `verification_invalid`

This verification link is not valid.

### `verification_password_required`

Choose a password to finish the account.

### `workspace_collaboration_off`

This workspace is read-only for members. The owner can restore editing with a plan that includes collaboration.

### `workspace_limit`

Your plan has no room for another workspace. Use an existing workspace or change plans.
