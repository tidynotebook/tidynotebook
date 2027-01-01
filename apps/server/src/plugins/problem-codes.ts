/** The stable codes of the problems of this server, and their titles. */
import { accountPlanMessages } from '@tidynotebook/core';
import { tagRenameTitles } from './tag-rename-problems.ts';
import { workspaceTitles } from './workspace-refusal.ts';

/** Stable application error codes. Add a code, never reuse one. */
export type ProblemCode =
  | keyof typeof accountPlanMessages
  | keyof typeof workspaceTitles
  | keyof typeof tagRenameTitles
  | 'api_key_limit'
  | 'invalid_request'
  | 'oauth_request_invalid'
  | 'host_not_allowed'
  | 'edge_proof_required'
  | 'payload_too_large'
  | 'unsupported_media_type'
  | 'request_timeout'
  | 'unauthenticated'
  | 'forbidden'
  | 'origin_required'
  | 'not_found'
  | 'published_link_unavailable'
  | 'stale_head'
  | 'path_conflict'
  | 'read_only_folder'
  | 'read_only_key'
  | 'read_only_folder_limit'
  | 'mutation_reused'
  | 'purged'
  | 'snapshot_required'
  | 'history_replaced'
  | 'precondition_required'
  | 'invalid_path'
  | 'invalid_graph'
  | 'invalid_content'
  | 'heading_not_found'
  | 'archive_invalid'
  | 'archive_too_many_files'
  | 'archive_too_large'
  | 'export_too_large'
  | 'export_part_changed'
  | 'archive_job_running'
  | 'archive_jobs_busy'
  | 'storage_full'
  | 'import_incomplete'
  | 'import_commit_unknown'
  | 'too_many_files'
  | 'unrenderable_note'
  | 'epoch_mismatch'
  | 'unseen_work'
  | 'in_trash'
  | 'document_malformed'
  | 'document_dependency_missing'
  | 'document_unsupported'
  | 'document_too_large'
  | 'document_too_complex'
  | 'sync_protocol_unsupported'
  | 'notices_unavailable'
  | 'quota_exceeded'
  | 'managed_quota_exceeded'
  | 'rate_limited'
  | 'route_not_found'
  | 'not_ready'
  | 'shutting_down'
  | 'invalid_response'
  | 'internal_error'
  | 'last_administrator'
  | 'collaboration_off'
  | 'invitation_invalid'
  | 'invitation_used'
  | 'account_exists'
  | 'open_registration_unavailable'
  | 'password_breached'
  | 'registration_closed'
  | 'verification_invalid'
  | 'verification_password_required'
  | 'proof_invalid'
  | 'human_check_failed'
  | 'sign_ups_paused'
  | 'consent_required'
  | 'address_unverified'
  | 'account_unavailable'
  | 'provider_address_unverified'
  | 'provider_account_not_linked'
  | 'mailbox_taken'
  | 'theme_limit'
  | 'setting_locked'
  | 'setting_required'
  | 'legal_document_unfinished'
  | 'mail_password_required'
  | 'mail_failed'
  | 'account_locked'
  | 'controls_changed'
  | 'hosted_plan_writer_fenced'
  | 'scheduled_removal_disabled'
  | 'operator_off'
  | 'setup_code_invalid'
  | 'download_limit'
  | 'storage_busy'
  | 'storage_unavailable';

export const workspaceInvitationsOffTitle =
  'The owner of this workspace cannot add members now.';

/** Every problem code, each with the title that the guide page repeats. */
export const problemTitles: Readonly<Record<ProblemCode, string>> = {
  ...accountPlanMessages,
  ...tagRenameTitles,
  api_key_limit: 'The account keeps as many API keys as it may.',
  invalid_request: 'The request did not match the contract.',
  oauth_request_invalid:
    'This access request is not valid. Go back to the client and connect again.',
  host_not_allowed: 'The Host header is not served by this deployment.',
  edge_proof_required:
    'This deployment answers only through its configured edge.',
  payload_too_large: 'The request body is larger than the configured limit.',
  unsupported_media_type: 'The request media type is not supported.',
  epoch_mismatch: 'The note holds another generation of its document.',
  unseen_work: 'The deletion would hide text that this device has not seen.',
  in_trash: 'The note is in Trash, so it takes no new text.',
  document_malformed: 'The document work of the save is not readable.',
  document_dependency_missing:
    'The document work names work that the document does not hold.',
  document_unsupported:
    'The document work writes something other than the text of the note.',
  document_too_large: 'The document work passes a bound of the workspace.',
  document_too_complex:
    'The note has too many changes to join in one save. Send the saves one at a time, or keep the text as a new note.',
  sync_protocol_unsupported:
    'This deployment does not serve the sync protocol version of the caller.',
  notices_unavailable: 'This deployment does not open the notice stream now.',
  request_timeout: 'The request body stopped before it was complete.',
  unauthenticated: 'The request carries no usable session or token.',
  ...workspaceTitles,
  forbidden: 'The actor may not perform this operation.',
  origin_required:
    'A cookie authenticated write must name the configured origin.',
  not_found: 'The requested resource does not exist.',
  published_link_unavailable: 'This link is not available.',
  stale_head: 'The accepted head of a file has moved on.',
  path_conflict: 'Another live file already holds that path.',
  read_only_folder: 'An app can only read this folder.',
  read_only_key: 'This API key can only read.',
  read_only_folder_limit: 'The workspace has too many marked folders.',
  mutation_reused:
    'That mutation identity was already used for another operation.',
  purged: 'The file was permanently deleted and cannot be written again.',
  snapshot_required:
    'The snapshot expired or the cursor predates the retained window. Start a fresh snapshot.',
  history_replaced: 'The server no longer has the history of this cursor.',
  precondition_required: 'The operation needs a precondition.',
  invalid_path: 'The path does not follow the workspace path rules.',
  invalid_graph: 'The submitted revisions are not a valid change.',
  invalid_content: 'The submitted content is not valid.',
  heading_not_found: 'The note does not name this section one time.',
  archive_invalid: 'The file is not a zip archive that this server can read.',
  archive_too_many_files:
    'The archive holds more files than one import can take.',
  archive_too_large:
    'The files of the archive are larger than one import can take.',
  export_part_changed: 'The export part changed. Download this part again.',
  export_too_large: 'The workspace holds more than one zip archive can take.',
  archive_job_running: 'An import or an export of this account runs now.',
  archive_jobs_busy:
    'The server runs as many imports and exports as it can now.',
  storage_full: 'The server has no room for this file now.',
  import_incomplete: 'The import stopped before every file came in.',
  import_commit_unknown: 'The import result could not be confirmed.',
  too_many_files: 'The change rewrites more files than one request may hold.',
  unrenderable_note: 'The note cannot be read as Markdown.',
  quota_exceeded: 'The account has no room left for new content.',
  managed_quota_exceeded:
    'The workspace is out of storage. Ask the owner to free space or change plans, then retry.',
  last_administrator:
    'The installation keeps at least one enabled administrator.',
  collaboration_off: workspaceInvitationsOffTitle,
  invitation_invalid: 'This invitation is not valid.',
  invitation_used: 'This invitation was used already.',
  account_exists: 'An account already signs in with this address.',
  open_registration_unavailable:
    'The installation lacks a part that open registration needs.',
  password_breached: 'This password is in a list of leaked passwords.',
  registration_closed: 'This installation takes new accounts by invitation.',
  verification_invalid: 'This verification link is not valid.',
  verification_password_required: 'Choose a password to finish the account.',
  proof_invalid: 'The proof of work of this sign-up does not count.',
  human_check_failed: 'The Turnstile check of this sign-up did not pass.',
  sign_ups_paused: 'The server cannot send sign-up messages now.',
  consent_required: 'The current legal documents need consent.',
  address_unverified: 'The address of this account is not proved yet.',
  account_unavailable: 'This account cannot sign in.',
  provider_address_unverified:
    'The sign-in provider did not confirm this email address.',
  provider_account_not_linked:
    'An account uses this address, but the sign-in provider cannot sign in to it.',
  mailbox_taken: 'An account already uses another address of the same inbox.',
  theme_limit: 'The account keeps as many imported themes as it may.',
  setting_locked: 'The server environment sets this setting.',
  setting_required: 'Open registration needs this setting.',
  legal_document_unfinished: 'The text still holds a blank of the template.',
  mail_password_required: 'A user name of the mail server needs its password.',
  mail_failed: 'The mail server did not take the message.',
  rate_limited: 'Too many attempts were made in a short time.',
  account_locked: 'The account is locked.',
  controls_changed: 'The controls of the account changed.',
  hosted_plan_writer_fenced: 'The hosted plan writer epoch is no longer valid.',
  scheduled_removal_disabled:
    'This installation has stopped scheduled account removal.',
  operator_off: 'This installation serves no operator API.',
  setup_code_invalid: 'The setup code is not correct.',
  download_limit: 'A limit of this month stops this download.',
  storage_busy: 'The object store takes no more writes this month.',
  storage_unavailable: 'Storage is temporarily unavailable.',
  route_not_found: 'No operation serves this method and path.',
  not_ready: 'The service cannot accept traffic yet.',
  shutting_down: 'The service is stopping and accepts no new traffic.',
  invalid_response: 'The service produced a response outside the contract.',
  internal_error: 'The service failed to complete the request.',
};
