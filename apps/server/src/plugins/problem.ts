/**
 * RFC 9457 problem details for every failure that leaves the HTTP boundary.
 *
 * A problem carries a stable `code` that a client can branch on, the request
 * id, and a short explanation. It never carries note content, a secret, a
 * rejected value, or a stack trace.
 */
import type { ValidationIssue } from '@tidynotebook/api-contract';
import {
  accountPlanMessages,
  isNoteRefusal,
  type DomainError,
  type DomainErrorCode,
  type NoteRefusal,
  type Result,
  type UsageLimit,
  type UsageRefusal,
} from '@tidynotebook/core';
import {
  ArchiveCommitUnknownError,
  writeRefusalCode,
  isDatabaseTimeout,
  isDatabaseUnavailable,
  markdownLimitCode,
  WorkspaceUnavailableError,
} from '@tidynotebook/storage-server';
import { readProperty } from '../values.ts';

/** Media type of every error response. */
export const problemMediaType = 'application/problem+json';

/**
 * The start of the type of every problem. The code follows it as the
 * fragment, so the type opens the guide page of the problem codes,
 * `docs/guide/problems.md`, at the heading of that code.
 */
export const problemTypeBase = 'https://docs.tidynotebook.com/problems/#';
export const storageRetryAfterSeconds = '1';

/** Stable application error codes. Add a code, never reuse one. */
export type ProblemCode =
  | keyof typeof accountPlanMessages
  | 'last_workspace'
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
  | 'mutation_reused'
  | 'purged'
  | 'snapshot_required'
  | 'precondition_required'
  | 'invalid_path'
  | 'invalid_graph'
  | 'invalid_content'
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
  | 'document_malformed'
  | 'document_dependency_missing'
  | 'document_unsupported'
  | 'document_too_large'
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
  | 'member_limit'
  | 'collaboration_off'
  | 'invitation_invalid'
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

/** Problem details body. Extra members are permitted by RFC 9457. */
export type Problem = {
  readonly type: string;
  readonly title: string;
  readonly status: number;
  readonly detail: string;
  readonly instance: string;
  readonly code: ProblemCode;
  readonly requestId: string;
  readonly issues?: readonly ValidationIssue[];
  /** Files that a content failure refers to. Identifiers only. */
  readonly fileIds?: readonly string[];
  /** The parts that open registration lacks. */
  readonly missing?: readonly string[];
  /** The blanks of a template that a legal text still holds. */
  readonly blanks?: readonly string[];
  /** The kind of a failed test message. */
  readonly reason?: string;
  /** The limit of the grammar that a refused note is over. */
  readonly noteRefusal?: NoteRefusal;
  /** The limit of the month that refused the request. */
  readonly limit?: UsageLimit;
  readonly freePlaces?: number;
};

export const workspaceInvitationsOffTitle =
  'The owner of this workspace cannot add members now.';

const titles: Readonly<Record<ProblemCode, string>> = {
  ...accountPlanMessages,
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
  document_malformed: 'The document work of the save is not readable.',
  document_dependency_missing:
    'The document work names work that the document does not hold.',
  document_unsupported:
    'The document work writes something other than the text of the note.',
  document_too_large: 'The document work passes a bound of the workspace.',
  sync_protocol_unsupported:
    'This deployment does not serve the sync protocol version of the caller.',
  notices_unavailable: 'This deployment does not open the notice stream now.',
  request_timeout: 'The request body stopped before it was complete.',
  unauthenticated: 'The request carries no usable session or token.',
  last_workspace: 'Keep at least one workspace.',
  forbidden: 'The actor may not perform this operation.',
  origin_required:
    'A cookie authenticated write must name the configured origin.',
  not_found: 'The requested resource does not exist.',
  published_link_unavailable: 'This link is not available.',
  stale_head: 'The accepted head of a file has moved on.',
  path_conflict: 'Another live file already holds that path.',
  mutation_reused:
    'That mutation identity was already used for another operation.',
  purged: 'The file was permanently deleted and cannot be written again.',
  snapshot_required:
    'The snapshot expired or the cursor predates the retained window. Start a fresh snapshot.',
  precondition_required: 'The operation needs a precondition.',
  invalid_path: 'The path does not follow the workspace path rules.',
  invalid_graph: 'The submitted revisions are not a valid change.',
  invalid_content: 'The submitted content is not valid.',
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
  member_limit: 'The workspace member limit would be exceeded.',
  collaboration_off: workspaceInvitationsOffTitle,
  invitation_invalid: 'This invitation is not valid.',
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

/** Every problem code, each with the title that the guide page repeats. */
export const problemTitles: Readonly<Record<ProblemCode, string>> = titles;

/** Request contract failure raised by the boundary validator. */
export class RequestContractError extends Error {
  readonly slot: string;
  readonly issues: readonly ValidationIssue[];

  constructor(slot: string, issues: readonly ValidationIssue[]) {
    super(`The ${slot} of the request did not match the contract.`);
    this.name = 'RequestContractError';
    this.slot = slot;
    this.issues = issues;
  }
}

/** Request body media type that the operation does not accept. */
export class RequestMediaTypeError extends Error {
  readonly accepted: string;

  constructor(accepted: string) {
    super(`This operation accepts only ${accepted} request bodies.`);
    this.name = 'RequestMediaTypeError';
    this.accepted = accepted;
  }
}

/**
 * The request carries no usable session.
 *
 * The answer never says whether an address exists or whether the session
 * expired, because both would help an attacker.
 */
export class UnauthenticatedError extends Error {
  constructor(detail = 'Sign in before calling this operation.') {
    super(detail);
    this.name = 'UnauthenticatedError';
  }
}

/**
 * The actor is known but may not perform the operation.
 *
 * A denied role and a denied rule such as the removal of the last owner both
 * use this failure, so an answer never discloses which of the two applied.
 */
export function accountPlanRefusal(
  sqlState: string | null,
): keyof typeof accountPlanMessages | null {
  switch (sqlState) {
    case 'NA007':
      return 'workspace_limit';
    case 'NA008':
      return 'publishing_off';
    case 'NA009':
      return 'reminder_service_off';
    case 'NA010':
      return 'workspace_collaboration_off';
    default:
      return null;
  }
}

export class AccountPlanError extends Error {
  readonly planCode: keyof typeof accountPlanMessages;

  constructor(planCode: keyof typeof accountPlanMessages) {
    super(accountPlanMessages[planCode]);
    this.planCode = planCode;
    this.name = 'AccountPlanError';
  }
}

export class ForbiddenError extends Error {
  constructor(detail = 'The actor may not perform this operation.') {
    super(detail);
    this.name = 'ForbiddenError';
  }
}

/**
 * A cookie authenticated write that names no origin.
 *
 * A browser always sends `Origin` or `Sec-Fetch-Site` on a write. A request
 * with neither did not come from a browser page.
 */
export class OriginRequiredError extends Error {
  constructor(
    detail = 'A cookie authenticated write must name the configured origin.',
  ) {
    super(detail);
    this.name = 'OriginRequiredError';
  }
}

/**
 * A precondition that the operation needs, and the request did not carry.
 *
 * A write of an existing file needs the entity tag of the head that the client
 * read. Without it the server would have to guess, and a lost update would
 * follow, so the request is answered with 428 and repeated with the tag.
 */
export class PreconditionRequiredError extends Error {
  constructor(detail = 'The operation needs a precondition.') {
    super(detail);
    this.name = 'PreconditionRequiredError';
  }
}

/**
 * A payload that exceeds the configured size or pixel limit.
 */
export class PayloadTooLargeError extends Error {
  constructor(detail = titles.payload_too_large) {
    super(detail);
    this.name = 'PayloadTooLargeError';
  }
}

/**
 * A request body that stopped arriving.
 *
 * A route that reads a streamed body bounds the gap between two chunks. The
 * bound is not a bound on the whole body, because a large file over a slow
 * link is not a fault. See `plugins/body-idle-timeout.ts`.
 */
export class RequestTimeoutError extends Error {
  constructor(detail = titles.request_timeout) {
    super(detail);
    this.name = 'RequestTimeoutError';
  }
}

/**
 * A media type that the operation does not accept.
 */
export class UnsupportedMediaTypeError extends Error {
  constructor(detail = titles.unsupported_media_type) {
    super(detail);
    this.name = 'UnsupportedMediaTypeError';
  }
}

/**
 * Submitted content that is invalid or malformed.
 */
export class InvalidContentError extends Error {
  readonly fileIds: readonly string[];

  constructor(
    detail = titles.invalid_content,
    fileIds: readonly string[] = [],
  ) {
    super(detail);
    this.name = 'InvalidContentError';
    this.fileIds = fileIds;
  }
}

/** The kind of an archive that an import refuses (issue 243). */
export type ArchiveRefusal =
  'archive_invalid' | 'archive_too_many_files' | 'archive_too_large';

/**
 * An import archive that the server does not read.
 *
 * Each kind is its own problem code with its own title, so the answer names
 * the real cause: an archive that is not a zip archive the server can read,
 * an archive with more files than one import takes, or files that expand
 * past the bound of one import. The detail states the bound and never a
 * path or a byte of the archive.
 */
export class ArchiveRefusedError extends Error {
  readonly refusal: ArchiveRefusal;

  constructor(refusal: ArchiveRefusal, detail: string) {
    super(detail);
    this.name = 'ArchiveRefusedError';
    this.refusal = refusal;
  }
}

/** The kind of an archive job that the server does not start now. */
export type ArchiveJobRefusal = 'archive_job_running' | 'archive_jobs_busy';

/**
 * An import or an export that waits for another one.
 *
 * The account runs its limit of archive jobs, which answers 429, or the
 * installation runs its limit, which answers 503. Both answers carry
 * `Retry-After`.
 */
export class ArchiveJobRefusedError extends Error {
  readonly refusal: ArchiveJobRefusal;

  constructor(refusal: ArchiveJobRefusal, detail: string) {
    super(detail);
    this.name = 'ArchiveJobRefusedError';
    this.refusal = refusal;
  }
}

export class ArchiveJobLeaseLostError extends Error {
  constructor() {
    super(
      'The server could not keep the space reserved for the import. Try again.',
    );
    this.name = 'ArchiveJobLeaseLostError';
  }
}

/** A file that the storage volume has no room for now. */
export class StorageFullError extends Error {
  constructor(detail: string) {
    super(detail);
    this.name = 'StorageFullError';
  }
}

/**
 * An import that a failure of the service stopped after its first commit. The
 * detail states how many files came in.
 */
export class ImportIncompleteError extends Error {
  readonly code: 'import_incomplete' | 'storage_unavailable';

  constructor(
    detail: string,
    code: ImportIncompleteError['code'] = 'import_incomplete',
  ) {
    super(detail);
    this.name = 'ImportIncompleteError';
    this.code = code;
  }
}

export class ImportStateError extends Error {
  readonly reason: 'import_retained' | 'import_replaced' | 'import_closed';

  constructor(cause: unknown, reason: ImportStateError['reason']) {
    super('The server knows the state of the import archive.', { cause });
    this.name = 'ImportStateError';
    this.reason = reason;
  }
}

/**
 * What a person reads when the grammar refuses one note of an import.
 *
 * The import checks every note before its first commit, so no file has an
 * identifier yet. The sentence names the note by its place in the zip file,
 * without the `.md` suffix, so the person can find it, and states what to
 * change in it.
 */
const importNoteRefusals: Readonly<
  Record<NoteRefusal, (name: string) => string>
> = {
  note_too_large: (name) =>
    `The note "${name}" in the zip file is too large. Move some of its text to another note, then import again.`,
  note_too_deep: (name) =>
    `The note "${name}" in the zip file has too many levels of lists, quotes or HTML. Remove some levels, then import again.`,
  note_too_many_marks: (name) =>
    `A paragraph of the note "${name}" in the zip file has too many formatting marks. Divide the paragraph, then import again.`,
  note_too_many_cells: (name) =>
    `The tables of the note "${name}" in the zip file have too many cells. Move some rows to another note, then import again.`,
};

/**
 * A note of an import that the Markdown package refuses.
 *
 * It answers with the problem code of every refused note, and its detail
 * names the note and the cause, from `importNoteRefusals`.
 */
export class ImportNoteRefusedError extends Error {
  readonly refusal: NoteRefusal;

  constructor(refusal: NoteRefusal, path: string) {
    const name = path.endsWith('.md') ? path.slice(0, -'.md'.length) : path;
    super(importNoteRefusals[refusal](name));
    this.name = 'ImportNoteRefusedError';
    this.refusal = refusal;
  }
}

/**
 * A workspace that one export archive cannot hold (issue 243).
 *
 * The export plans the archive from the live heads before its first byte, and
 * only then streams it, so this refusal is an answer of its own and never a
 * download that stops in the middle.
 */
export class ExportTooLargeError extends Error {
  constructor(detail: string) {
    super(detail);
    this.name = 'ExportTooLargeError';
  }
}

export class ExportPartChangedError extends Error {
  constructor() {
    super(titles.export_part_changed);
    this.name = 'ExportPartChangedError';
  }
}

/**
 * An expected outcome of a content operation, on its way out of the boundary.
 *
 * The core returns a `DomainError` rather than throwing one. A handler that
 * cannot continue turns it into this error, so the mapping from a domain code
 * to a status and a problem code lives in one table below.
 */
export class DomainProblemError extends Error {
  readonly domain: DomainError;

  constructor(error: DomainError) {
    super(domainTitles[error.code]);
    this.name = 'DomainProblemError';
    this.domain = error;
  }
}

/**
 * The value of a domain result, or its failure as a problem response.
 *
 * Every handler that answers a domain failure with the table below reads its
 * result through this one function.
 */
export function unwrapDomain<T>(result: Result<T>): T {
  if (result.ok) return result.value;
  throw new DomainProblemError(result.error);
}

/**
 * The status and the problem code of every domain failure.
 *
 * The statuses follow RFC 9110: a failed precondition is 412, a state that
 * cannot hold both values is 409, a permanently removed record is 410, a well
 * formed request whose content cannot be accepted is 422, and a workspace
 * without room answers 413 like any other body that is too large for the
 * limit.
 */
const domainStatus: Readonly<
  Record<DomainErrorCode, { status: number; code: ProblemCode }>
> = {
  last_workspace: { status: 409, code: 'last_workspace' },
  forbidden: { status: 403, code: 'forbidden' },
  not_found: { status: 404, code: 'not_found' },
  stale_head: { status: 412, code: 'stale_head' },
  path_conflict: { status: 409, code: 'path_conflict' },
  mutation_reused: { status: 409, code: 'mutation_reused' },
  purged: { status: 410, code: 'purged' },
  snapshot_required: { status: 410, code: 'snapshot_required' },
  unsupported_version: { status: 400, code: 'invalid_request' },
  invalid_path: { status: 422, code: 'invalid_path' },
  invalid_graph: { status: 422, code: 'invalid_graph' },
  invalid_content: { status: 422, code: 'invalid_content' },
  too_many_files: { status: 422, code: 'too_many_files' },
  note_too_large: { status: 422, code: 'unrenderable_note' },
  note_too_deep: { status: 422, code: 'unrenderable_note' },
  note_too_many_marks: { status: 422, code: 'unrenderable_note' },
  note_too_many_cells: { status: 422, code: 'unrenderable_note' },
  // The refusals of one document. Each of them leaves the accepted state as
  // it was, so the device keeps its work and acts on the answer.
  epoch_mismatch: { status: 409, code: 'epoch_mismatch' },
  unseen_work: { status: 409, code: 'unseen_work' },
  document_malformed: { status: 422, code: 'document_malformed' },
  document_dependency_missing: {
    status: 422,
    code: 'document_dependency_missing',
  },
  document_unsupported: { status: 422, code: 'document_unsupported' },
  document_too_large: { status: 413, code: 'document_too_large' },
  published_link_unavailable: {
    status: 404,
    code: 'published_link_unavailable',
  },
  quota: { status: 413, code: 'quota_exceeded' },
  managed_quota: { status: 413, code: 'managed_quota_exceeded' },
  last_administrator: { status: 409, code: 'last_administrator' },
  member_limit: { status: 403, code: 'member_limit' },
  collaboration_off: { status: 403, code: 'collaboration_off' },
  // An expired, used, revoked or unknown invitation returns the same code.
  invitation_invalid: { status: 403, code: 'invitation_invalid' },
  account_exists: { status: 409, code: 'account_exists' },
  open_registration_unavailable: {
    status: 422,
    code: 'open_registration_unavailable',
  },
  // The library answers the same refusal with 400, so the two read alike.
  password_breached: { status: 400, code: 'password_breached' },
  registration_closed: { status: 403, code: 'registration_closed' },
  // The one refusal of a verification link. An expired, a replaced and an
  // unknown token all answer it, so the answer states nothing more.
  verification_invalid: { status: 403, code: 'verification_invalid' },
  // The person chooses the password at the link, before the account exists.
  verification_password_required: {
    status: 409,
    code: 'verification_password_required',
  },
  // One refusal for a forged, an expired, a reused and a weak proof.
  proof_invalid: { status: 403, code: 'proof_invalid' },
  // One refusal for an absent, a used, a forged and an unchecked token.
  human_check_failed: { status: 403, code: 'human_check_failed' },
  // The daily budget of sign-up messages is used. It is the same for every
  // address, so the answer states nothing about one.
  sign_ups_paused: { status: 429, code: 'sign_ups_paused' },
  // The versions that the person saw are not the current ones, or the
  // sign-up gave no consent.
  consent_required: { status: 409, code: 'consent_required' },
  // The account keeps as many imported themes as it may.
  api_key_limit: { status: 409, code: 'api_key_limit' },
  theme_limit: { status: 409, code: 'theme_limit' },
  // A group that the environment sets, and a part that open registration
  // needs, do not change in the application.
  setting_locked: { status: 409, code: 'setting_locked' },
  setting_required: { status: 409, code: 'setting_required' },
  legal_document_unfinished: {
    status: 422,
    code: 'legal_document_unfinished',
  },
  mail_password_required: { status: 400, code: 'mail_password_required' },
  // A locked account keeps a fixed list of operations.
  account_locked: { status: 423, code: 'account_locked' },
  // A write of the controls named an old revision.
  controls_changed: { status: 409, code: 'controls_changed' },
  hosted_plan_writer_fenced: { status: 409, code: 'hosted_plan_writer_fenced' },
  scheduled_removal_disabled: {
    status: 403,
    code: 'scheduled_removal_disabled',
  },
};

/** The explanation of one domain failure. It names no path and no content. */
const domainTitles: Readonly<Record<DomainErrorCode, string>> = {
  api_key_limit:
    'The account keeps 25 API keys. Revoke one before you create another.',
  last_workspace: 'Keep at least one workspace.',
  forbidden: 'The actor may not perform this operation.',
  not_found: 'The requested resource does not exist.',
  stale_head:
    'The accepted head of a file has moved on. Read it again and resolve the difference.',
  path_conflict: 'Another live file already holds one of the requested paths.',
  mutation_reused:
    'That mutation identity was already used for another operation.',
  purged:
    'The file was permanently deleted, so this identifier can never be written again.',
  snapshot_required:
    'The snapshot expired or the cursor predates the retained window. Start a fresh snapshot and keep local work.',
  epoch_mismatch:
    'The note holds another generation of its document. Read the current document, then save again.',
  unseen_work:
    'The deletion would hide text that this device has not seen. Read the text first.',
  document_malformed: 'The document work of the save is not readable.',
  document_dependency_missing:
    'The document work names an insertion or a deletion that the document does not hold.',
  document_unsupported:
    'The document work writes something other than the text of the note.',
  document_too_large:
    'The document work, or the document it would produce, passes a bound of the workspace.',
  unsupported_version:
    'The requested sync protocol version is not served. No data was changed.',
  invalid_path: 'A submitted path does not follow the workspace path rules.',
  invalid_graph:
    'The submitted revisions are not a valid change of the stored history.',
  invalid_content: 'Submitted content does not match its declared digest.',
  too_many_files:
    'The change rewrites more files than one request may hold. Move fewer files at a time.',
  // The web names the same causes in the same words when it keeps a refused
  // save (`apps/web/src/lib/parked-saves.ts`).
  note_too_large:
    'This note is too large. Move some of its text to another note.',
  note_too_deep:
    'This note nests too deeply. Remove some levels of lists, quotes or HTML.',
  note_too_many_marks:
    'A paragraph of this note has too many formatting marks. Divide the paragraph.',
  note_too_many_cells:
    'The tables of this note have too many cells. Move some rows to another note.',
  // The one refusal of the reader path. The word is the word of
  // `titles.published_link_unavailable` and of `PublishedRefusal` in the
  // contract, so a refusal that arrives as a domain failure and a refusal that
  // arrives as `PublishedLinkUnavailableError` read the same.
  published_link_unavailable: 'This link is not available.',
  quota: 'The account has no room left for new content.',
  managed_quota: titles.managed_quota_exceeded,
  last_administrator:
    'The change would leave the installation with no enabled administrator.',
  member_limit: 'The workspace member limit would be exceeded.',
  collaboration_off: workspaceInvitationsOffTitle,
  invitation_invalid: 'This invitation is not valid. Ask for a new one.',
  account_exists: 'An account already signs in with this address.',
  open_registration_unavailable:
    'The installation lacks a part that open registration needs.',
  password_breached:
    'This password is in a list of leaked passwords. Choose another one.',
  registration_closed:
    'This installation takes new accounts by invitation. Ask an administrator for one.',
  verification_invalid:
    'This link is not valid any more. Sign up again to get a new link.',
  verification_password_required:
    'Set a password to finish your account in this browser.',
  proof_invalid: 'The check of this browser did not finish. Try again.',
  human_check_failed:
    'The security check did not pass. Wait until the check above the button shows a tick, then try again.',
  sign_ups_paused: 'The server cannot send email now. Try again later.',
  consent_required:
    'The terms or the privacy notice changed. Read them again and accept them.',
  theme_limit:
    'The account already keeps as many imported themes as it may. Delete one first.',
  setting_locked:
    'The server environment sets this setting, so it changes there and not here.',
  setting_required:
    'Open registration needs this setting. Close open registration first.',
  legal_document_unfinished:
    'The text still holds a blank of the template. Fill each blank first.',
  mail_password_required:
    'A user name of the mail server needs its password. Enter the password, or leave the user name empty.',
  account_locked:
    'The account is locked. It keeps only the operations that unlock it, export its notes or remove it.',
  scheduled_removal_disabled: titles.scheduled_removal_disabled,
  controls_changed:
    'The controls of the account changed after they were read. Read them again, then write the change.',
  hosted_plan_writer_fenced:
    'Stop this hosted plan writer. Claim a new epoch only while holding the delivery lock.',
};

/**
 * The refusal of the open policy, with the parts that the installation lacks.
 * The answer names each missing part, so the administrator knows what to
 * configure.
 */
export class OpenRegistrationUnavailableError extends Error {
  readonly missing: readonly string[];

  constructor(missing: readonly string[]) {
    super(domainTitles.open_registration_unavailable);
    this.name = 'OpenRegistrationUnavailableError';
    this.missing = [...missing];
  }
}

/**
 * A legal text that still holds a blank of the template. The answer names each
 * blank, so the page can show the fields that are left.
 */
export class LegalDocumentUnfinishedError extends Error {
  readonly blanks: readonly string[];

  constructor(blanks: readonly string[]) {
    super(domainTitles.legal_document_unfinished);
    this.name = 'LegalDocumentUnfinishedError';
    this.blanks = [...blanks];
  }
}

/**
 * A test message or an invitation that did not go. The answer names the kind of the failure and
 * never the answer of the mail server, which can name a host or an address.
 */
export class MailFailedError extends Error {
  readonly reason: string;

  constructor(reason: string) {
    super('The mail server did not take the message.');
    this.name = 'MailFailedError';
    this.reason = reason;
  }
}

/**
 * The one refusal of the reader path of a published link.
 *
 * A link that never existed, a revoked link, an expired link, a wrong
 * password, a note outside the scope and a picture that no note in scope
 * names all raise this one failure. The constructor takes nothing, so no caller
 * can put a word in the answer that tells the causes apart, and
 * `PublishedRefusal` in the contract fixes every member of the body, so the
 * boundary refuses an answer that carries one.
 */
export class PublishedLinkUnavailableError extends Error {
  constructor() {
    super(titles.published_link_unavailable);
    this.name = 'PublishedLinkUnavailableError';
  }
}

/**
 * The account of the session is locked, and the operation is not one that a
 * locked account keeps. The list of `packages/core` decides.
 */
export class AccountLockedError extends Error {
  constructor() {
    super(
      'The account is locked. It keeps only the operations that unlock it, export its notes or remove it.',
    );
    this.name = 'AccountLockedError';
  }
}

/**
 * The account of the session has not accepted the current legal documents,
 * and the operation is not one that it keeps until it does. The list of
 * `packages/core` decides. A refused consent of a sign-up is the domain code at
 * 409, and this is the session refusal at 403.
 */
export class ConsentRequiredError extends Error {
  constructor() {
    super(
      'The terms or the privacy notice changed. Accept them before you continue.',
    );
    this.name = 'ConsentRequiredError';
  }
}

/** The detail of each limit of the month that refuses a request. */
const usageDetails: Readonly<Record<UsageLimit, string>> = {
  downloads:
    'The download limit of this month is reached. Downloads start again next month.',
  object_reads:
    'The object store took the most reads of this month. Attachments start again next month.',
  object_writes:
    'The object store took the most writes of this month. Uploads and imports start again next month.',
};

/**
 * A request past a limit of the month. An export, an attachment or a sync
 * snapshot past the download limit, and an attachment past the object read cap,
 * answer `download_limit` with 429. An upload or an import past the object
 * write cap answers `storage_busy` with 503. The problem and the
 * `notesapp-limit` header name the limit, so a client names the cause, and
 * `retry-after` names the start of the next month in UTC.
 */
export class UsageRefusedError extends Error {
  readonly refusal: UsageRefusal;

  constructor(refusal: UsageRefusal) {
    super(usageDetails[refusal.limit]);
    this.name = 'UsageRefusedError';
    this.refusal = refusal;
  }
}

/**
 * The installation names no operator token, so the operator API is off. The
 * answer is the not-found answer of the operation, with its own code.
 */
export class OperatorOffError extends Error {
  constructor() {
    super('This installation serves no operator API.');
    this.name = 'OperatorOffError';
  }
}

/**
 * A first account whose setup code is missing or wrong. A missing and a
 * wrong code answer the same, so the answer states nothing about the code.
 */
export class SetupCodeInvalidError extends Error {
  constructor() {
    super(
      'The setup code is missing or not correct. Find it in the log of the server.',
    );
    this.name = 'SetupCodeInvalidError';
  }
}

/**
 * A caller that failed a credential too often in one window of the attempt
 * counter. The answer is the one of the attempt limit.
 */
export class AttemptsExceededError extends Error {
  readonly statusCode = 429;

  constructor() {
    super(titles.rate_limited);
    this.name = 'AttemptsExceededError';
  }
}

/** The named resource does not exist, or the actor may not see that it does. */
export class NotFoundError extends Error {
  constructor(detail = 'The requested resource does not exist.') {
    super(detail);
    this.name = 'NotFoundError';
  }
}

/**
 * Response contract failure. The invalid body is dropped here on purpose, so
 * the failure cannot leak the content that the contract rejected.
 */
export class ResponseContractError extends Error {
  readonly status: number;
  readonly mediaType: string;

  constructor(status: number, mediaType: string) {
    super(
      `The service produced a ${String(status)} ${mediaType} response that the contract does not allow.`,
    );
    this.name = 'ResponseContractError';
    this.status = status;
    this.mediaType = mediaType;
  }
}

/** Builds a problem body. */
export function createProblem(input: {
  readonly code: ProblemCode;
  readonly status: number;
  readonly detail: string;
  readonly instance: string;
  readonly requestId: string;
  readonly issues?: readonly ValidationIssue[];
  readonly fileIds?: readonly string[];
  readonly missing?: readonly string[];
  readonly blanks?: readonly string[];
  readonly reason?: string;
  readonly noteRefusal?: NoteRefusal;
  readonly limit?: UsageLimit;
  readonly freePlaces?: number;
}): Problem {
  const issues = input.issues ?? [];
  const fileIds = input.fileIds ?? [];
  const missing = input.missing ?? [];
  const blanks = input.blanks ?? [];
  return {
    type: `${problemTypeBase}${input.code}`,
    title: titles[input.code],
    status: input.status,
    detail: input.detail,
    instance: input.instance,
    code: input.code,
    requestId: input.requestId,
    ...(issues.length > 0 ? { issues } : {}),
    ...(fileIds.length > 0 ? { fileIds } : {}),
    ...(missing.length > 0 ? { missing } : {}),
    ...(blanks.length > 0 ? { blanks } : {}),
    ...(input.reason === undefined ? {} : { reason: input.reason }),
    ...(input.noteRefusal === undefined
      ? {}
      : { noteRefusal: input.noteRefusal }),
    ...(input.limit === undefined ? {} : { limit: input.limit }),
    ...(input.freePlaces === undefined ? {} : { freePlaces: input.freePlaces }),
  };
}

/**
 * SQLSTATE codes of a text parameter with a character that PostgreSQL cannot
 * hold. Stored text never has one, so the request is always the source.
 */
const unstorableTextCodes = new Set(['22021', '22P05']);

/** Status and code that an unexpected failure maps to. */
export function classifyError(error: unknown): {
  status: number;
  code: ProblemCode;
  detail: string;
  issues: readonly ValidationIssue[];
  fileIds?: readonly string[];
  missing?: readonly string[];
  blanks?: readonly string[];
  reason?: string;
  noteRefusal?: NoteRefusal;
  limit?: UsageLimit;
  freePlaces?: number;
} {
  if (error instanceof ImportStateError)
    return { ...classifyError(error.cause), reason: error.reason };
  if (error instanceof LegalDocumentUnfinishedError)
    return {
      status: 422,
      code: 'legal_document_unfinished',
      detail: error.message,
      issues: [],
      blanks: error.blanks,
    };
  if (error instanceof MailFailedError)
    return {
      status: 422,
      code: 'mail_failed',
      detail: error.message,
      issues: [],
      reason: error.reason,
    };
  if (error instanceof OpenRegistrationUnavailableError)
    return {
      status: 422,
      code: 'open_registration_unavailable',
      detail: error.message,
      issues: [],
      missing: error.missing,
    };
  if (error instanceof DomainProblemError) {
    const mapped = domainStatus[error.domain.code];
    return {
      status: mapped.status,
      code: mapped.code,
      detail: domainTitles[error.domain.code],
      issues: [],
      ...(error.domain.fileIds.length > 0
        ? { fileIds: error.domain.fileIds }
        : {}),
      ...(error.domain.freePlaces === undefined
        ? {}
        : { freePlaces: error.domain.freePlaces }),
      // A refused note names its limit, so a device keeps the cause.
      ...(isNoteRefusal(error.domain.code)
        ? { noteRefusal: error.domain.code }
        : {}),
    };
  }
  // A Markdown limit that no use case turned into a `Result` still answers
  // with the message for the author rather than with a server fault.
  const refused = markdownLimitCode(error);
  if (refused !== null) {
    const mapped = domainStatus[refused];
    return {
      status: mapped.status,
      code: mapped.code,
      detail: domainTitles[refused],
      issues: [],
      noteRefusal: refused,
    };
  }
  if (error instanceof PreconditionRequiredError)
    return {
      status: 428,
      code: 'precondition_required',
      detail: error.message,
      issues: [],
    };
  // A workspace that the actor cannot see and a workspace that does not exist
  // answer the same way, so the answer never discloses that it exists.
  if (error instanceof WorkspaceUnavailableError)
    return {
      status: 404,
      code: 'not_found',
      detail: titles.not_found,
      issues: [],
    };
  if (error instanceof ArchiveJobLeaseLostError)
    return {
      status: 503,
      code: 'storage_unavailable',
      detail: error.message,
      issues: [],
    };
  if (isDatabaseUnavailable(error) || isDatabaseTimeout(error))
    return {
      status: 503,
      code: 'storage_unavailable',
      detail: titles.storage_unavailable,
      issues: [],
    };
  if (error instanceof RequestContractError)
    return {
      status: 400,
      code: 'invalid_request',
      detail: error.message,
      issues: error.issues,
    };
  if (error instanceof ResponseContractError)
    return {
      status: 500,
      code: 'invalid_response',
      detail: titles.invalid_response,
      issues: [],
    };
  // The database refused a write to a workspace whose owner is locked, for
  // example the write of a member.
  const refusal = writeRefusalCode(error);
  const planRefusal =
    error instanceof AccountPlanError
      ? error.planCode
      : accountPlanRefusal(refusal);
  if (planRefusal !== null)
    return {
      status: 403,
      code: planRefusal,
      detail: accountPlanMessages[planRefusal],
      issues: [],
    };
  if (refusal === 'NA004')
    return {
      status: 423,
      code: 'account_locked',
      detail: domainTitles.account_locked,
      issues: [],
    };
  if (refusal !== null && unstorableTextCodes.has(refusal))
    return {
      status: 400,
      code: 'invalid_request',
      detail:
        'The request contains a character that cannot be stored, such as NUL.',
      issues: [],
    };
  if (error instanceof ConsentRequiredError)
    return {
      status: 403,
      code: 'consent_required',
      detail: error.message,
      issues: [],
    };
  if (error instanceof AccountLockedError)
    return {
      status: 423,
      code: 'account_locked',
      detail: error.message,
      issues: [],
    };
  if (error instanceof UsageRefusedError)
    return {
      status: error.refusal.code === 'download_limit' ? 429 : 503,
      code: error.refusal.code,
      detail: error.message,
      issues: [],
      limit: error.refusal.limit,
    };
  if (error instanceof SetupCodeInvalidError)
    return {
      status: 403,
      code: 'setup_code_invalid',
      detail: error.message,
      issues: [],
    };
  if (error instanceof OperatorOffError)
    return {
      status: 404,
      code: 'operator_off',
      detail: error.message,
      issues: [],
    };
  if (error instanceof UnauthenticatedError)
    return {
      status: 401,
      code: 'unauthenticated',
      detail: error.message,
      issues: [],
    };
  if (error instanceof ForbiddenError)
    return {
      status: 403,
      code: 'forbidden',
      detail: error.message,
      issues: [],
    };
  if (error instanceof OriginRequiredError)
    return {
      status: 403,
      code: 'origin_required',
      detail: error.message,
      issues: [],
    };
  if (error instanceof PublishedLinkUnavailableError)
    return {
      status: 404,
      code: 'published_link_unavailable',
      detail: error.message,
      issues: [],
    };
  if (error instanceof NotFoundError)
    return {
      status: 404,
      code: 'not_found',
      detail: error.message,
      issues: [],
    };
  if (error instanceof RequestMediaTypeError)
    return {
      status: 415,
      code: 'unsupported_media_type',
      detail: error.message,
      issues: [],
    };
  if (error instanceof UnsupportedMediaTypeError)
    return {
      status: 415,
      code: 'unsupported_media_type',
      detail: error.message,
      issues: [],
    };
  if (error instanceof PayloadTooLargeError)
    return {
      status: 413,
      code: 'payload_too_large',
      detail: error.message,
      issues: [],
    };
  if (error instanceof RequestTimeoutError)
    return {
      status: 408,
      code: 'request_timeout',
      detail: error.message,
      issues: [],
    };
  if (error instanceof ArchiveJobRefusedError)
    return {
      status: error.refusal === 'archive_job_running' ? 429 : 503,
      code: error.refusal,
      detail: error.message,
      issues: [],
    };
  if (error instanceof StorageFullError)
    return {
      status: 507,
      code: 'storage_full',
      detail: error.message,
      issues: [],
    };
  if (error instanceof ImportIncompleteError)
    return {
      status: 503,
      code: error.code,
      detail: error.message,
      reason: 'import_retained',
      issues: [],
    };
  if (error instanceof ArchiveCommitUnknownError)
    return {
      status: 503,
      code: 'import_commit_unknown',
      detail: error.message,
      issues: [],
    };
  if (error instanceof ImportNoteRefusedError)
    return {
      status: domainStatus[error.refusal].status,
      code: domainStatus[error.refusal].code,
      detail: error.message,
      issues: [],
      noteRefusal: error.refusal,
    };
  if (error instanceof ExportPartChangedError)
    return {
      status: 409,
      code: 'export_part_changed',
      detail: error.message,
      issues: [],
    };
  if (error instanceof ExportTooLargeError)
    return {
      status: 422,
      code: 'export_too_large',
      detail: error.message,
      issues: [],
    };
  if (error instanceof ArchiveRefusedError)
    return {
      // An archive that is too big is a body past a bound of the server, and
      // an archive that is not readable is content that cannot be accepted.
      status: error.refusal === 'archive_invalid' ? 422 : 413,
      code: error.refusal,
      detail: error.message,
      issues: [],
    };
  if (error instanceof InvalidContentError)
    return {
      status: 422,
      code: 'invalid_content',
      detail: error.message,
      issues: [],
      ...(error.fileIds !== undefined ? { fileIds: error.fileIds } : {}),
    };
  const code = fastifyErrorCode(error);
  if (readProperty(error, 'statusCode') === 429)
    return {
      status: 429,
      code: 'rate_limited',
      detail: titles.rate_limited,
      issues: [],
    };
  if (code === 'FST_ERR_CTP_BODY_TOO_LARGE')
    return {
      status: 413,
      code: 'payload_too_large',
      detail: titles.payload_too_large,
      issues: [],
    };
  // A request that declares a JSON body and sends none, which a client can do
  // by setting a content type on a DELETE, is a malformed request rather than
  // a server fault.
  if (
    code === 'FST_ERR_CTP_EMPTY_JSON_BODY' ||
    code === 'FST_ERR_CTP_INVALID_JSON_BODY'
  )
    return {
      status: 400,
      code: 'invalid_request',
      detail:
        'The request declares a JSON body but carries none, or carries one that is not JSON.',
      issues: [],
    };
  if (
    code === 'FST_ERR_CTP_INVALID_MEDIA_TYPE' ||
    code === 'FST_ERR_CTP_EMPTY_TYPE'
  )
    return {
      status: 415,
      code: 'unsupported_media_type',
      detail: titles.unsupported_media_type,
      issues: [],
    };
  return {
    status: 500,
    code: 'internal_error',
    detail: titles.internal_error,
    issues: [],
  };
}

function fastifyErrorCode(error: unknown): string {
  const value = readProperty(error, 'code');
  return typeof value === 'string' ? value : '';
}
