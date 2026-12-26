/**
 * Shared file domain types.
 *
 * These types describe what a client asks the workspace to accept and what an
 * accepted change looks like. They are separate from HTTP request models and
 * from storage rows. A transport adapter maps its own validated types to these
 * types; it never passes a parsed request body through as a domain value.
 *
 * Every identifier is a UUID string that the transport and the storage
 * boundaries validate. Domain code compares identifiers; it does not parse
 * them.
 */

/**
 * The text work of one save of a note.
 *
 * A save carries work, not text. The workspace applies the update to the
 * document of the note and derives the accepted text from the result, so two
 * devices that write at the same time keep both edits.
 *
 * `observed` is the complete state that the device had seen: the state vector
 * and the deletion set. It decides whether the save joins unseen work and
 * whether a deletion would hide an edit that the device never saw. A state
 * vector alone cannot answer either question, because it does not grow with a
 * deletion.
 */
export type DocumentWork =
  /** The work of one device, as an update of the document. */
  | { readonly kind: 'update'; readonly update: Uint8Array }
  /**
   * A text that the workspace writes into the document itself. A restore, an
   * import, and a link rewrite after a move take this form: they edit the
   * document of the note, so they keep its identities and its history.
   */
  | { readonly kind: 'text'; readonly text: string }
  /** No text work. A deletion states what the device had seen and no more. */
  | { readonly kind: 'none' };

export type DocumentSave = {
  readonly work: DocumentWork;
  readonly epoch: number;
  /**
   * The complete state that the device had seen, or null when the workspace
   * itself writes and therefore has seen everything.
   */
  readonly observed: Uint8Array | null;
};

/**
 * Immutable content of one revision.
 *
 * A note carries document work, and the workspace derives its text and digest
 * from the accepted document. Attachment content carries the identity of a
 * finalized immutable object, never its bytes, and keeps its declared digest.
 */
export type ContentRef =
  | {
      readonly kind: 'markdown';
      readonly document: DocumentSave;
    }
  | {
      readonly kind: 'attachment';
      readonly digest: string;
      readonly objectId: string;
    };

/**
 * The content of one revision as the workspace stores it.
 *
 * A note holds the text that its accepted document derives, with the digest
 * of that text. The domain never stores the update itself as content: the
 * document holds the work, and the revision holds what a reader sees.
 */
export type StoredContentRef =
  | {
      readonly kind: 'markdown';
      readonly digest: string;
      readonly text: string;
    }
  | {
      readonly kind: 'attachment';
      readonly digest: string;
      readonly objectId: string;
    };

/**
 * One revision that a client submits.
 *
 * `parents` holds zero identifiers for the first revision of a new file, one
 * for a normal revision, and two for an explicit merge. The actor and the
 * acceptance time are added by the workspace; a client cannot supply them.
 * `clientTime` stays informational.
 */
export type RevisionInput = {
  readonly id: string;
  readonly fileId: string;
  readonly parents: readonly string[];
  readonly path: string;
  readonly deleted: boolean;
  readonly content: ContentRef;
  readonly clientTime: string;
  readonly message: string | null;
  readonly restoredFrom: string | null;
};

/** One revision with the content that the workspace derived for it. */
export type StoredRevisionInput = Omit<RevisionInput, 'content'> & {
  readonly content: StoredContentRef;
  readonly contribution?: {
    readonly update: Uint8Array;
    readonly beforeVector: Uint8Array;
    readonly beforeObserved: Uint8Array;
    readonly epoch: number;
  };
};

/**
 * The document of one note after an accepted changeset.
 *
 * `merged` is true when the save joined work that the device had not seen.
 * Every device reads that mark in History, and the device that saved keeps
 * its own checkpoint for Review.
 */
export type DocumentWrite = {
  readonly fileId: string;
  readonly bytes: Uint8Array;
  /** False when the workspace already holds this document, as after a move. */
  readonly changed: boolean;
  readonly epoch: number;
  readonly state: Uint8Array;
  readonly merged: boolean;
  /**
   * The work that this changeset added to the document, as the feed sends it.
   * It is the delta from the state before this changeset, so a reader that
   * holds that state needs nothing else. For a note that comes back from
   * Trash it is the whole document, because a reader can hold no state of it.
   */
  readonly update: Uint8Array;
  /**
   * The state vector that `update` starts from. A step that adds work to `bytes`
   * writes `update` again from here, so `update` keeps the earlier work.
   */
  readonly vectorBefore: Uint8Array;
  /** The state vector after the change, so a reader can ask for a delta. */
  readonly vector: Uint8Array;
};

/**
 * One atomic operation over one or more files.
 *
 * `expectedHeads[fileId]` is the accepted head that the client saw. The value
 * `null` means that the file must not exist in accepted state. A save of a note
 * can name an older head than its parent. The path of that head then shows if
 * the client renamed the note or only carried its older path. `mutationId`
 * identifies a retry of the same operation.
 */
export type ChangesetInput = {
  readonly workspaceId: string;
  readonly mutationId: string;
  readonly deviceId: string;
  readonly expectedHeads: Readonly<Record<string, string | null>>;
  readonly revisions: readonly RevisionInput[];
};

/**
 * One revision as the workspace accepted it.
 *
 * The record carries the values that the workspace assigned: the verified
 * actor and the acceptance time. It carries no note text. A client that
 * submitted the revision already holds its content, and a caller that may not
 * read the workspace must not receive content through a write answer.
 */
export type AcceptedRevision = {
  readonly revisionId: string;
  readonly fileId: string;
  readonly parents: readonly string[];
  readonly path: string;
  readonly deleted: boolean;
  readonly digest: string;
  /** Size of the content in bytes. */
  readonly size: number;
  readonly actorAccountId: string;
  readonly serverTime: string;
  readonly message: string | null;
  /** The generation of the document, or null for an attachment. */
  readonly epoch: number | null;
  /** The complete state of the document, or null for an attachment. */
  readonly acceptedState: Uint8Array | null;
  /**
   * True when this save joined work that the device had not seen. History
   * marks the revision on every device, and the device that saved keeps its
   * checkpoint for Review.
   */
  readonly merged: boolean;
};

/**
 * One file whose accepted head moved between the client read and this commit.
 *
 * The workspace rebases a stale save on the current head, so a later save
 * still wins. The record says which head the save passed, so the client can
 * tell the person that text from another device is now only in history. It
 * carries no content and no path, because the accepted revision of the same
 * answer already names the path.
 */
export type SupersededHead = {
  readonly fileId: string;
  /** The accepted head that the client did not see, now a history entry. */
  readonly previousHeadRevisionId: string;
  /** The revision of this changeset that became the new accepted head. */
  readonly acceptedRevisionId: string;
};

/**
 * The outcome of an accepted changeset, also stored as a mutation receipt.
 *
 * The accepted revisions travel with the outcome, so an answer to a write is
 * built from the write itself rather than from a later read. A retry of the
 * same mutation therefore repeats the same records, and a caller that may
 * write but not read still receives its own acknowledgement.
 *
 * `superseded` is empty for the normal case. It names every file whose head
 * this changeset rebased, so the answer of a write reports a moved parent
 * instead of leaving the client to guess.
 */
export type AcceptedChangeset = {
  readonly mutationId: string;
  readonly revisionIds: readonly string[];
  readonly cursor: string;
  readonly revisions: readonly AcceptedRevision[];
  readonly superseded: readonly SupersededHead[];
  /** Absent when the changeset changed nothing for the connected apps. */
  readonly appAccess?: AppAccessChange;
};

/**
 * What a changeset changed for the connected apps in the read-only folders.
 *
 * Only the workspace knows the marks at the time of the change, so it says
 * this, and no device compares paths to find it.
 */
export type AppAccessChange = {
  /** The files that apps could only read before, and can change now. */
  readonly openedFileIds: readonly string[];
  /** The folders that got the mark of a folder that one of the files left. */
  readonly markedFolders: readonly string[];
};

/** The work that the documents of one changeset needed until now. */
export type RequestWork = {
  spent: number;
  /** The file of the operation, for the log of the server. */
  fileId: string;
  /** Starts the work of the next file. Other requests can run before it. */
  readonly start: (fileId: string) => Promise<void>;
  /** As `start`, but refuses the file when no work is left. */
  readonly open: (fileId: string) => Promise<Result<void>>;
};

/**
 * One changeset with everything that the workspace derived from it.
 *
 * Storage writes the revisions, the documents, the indexes, the cursor and
 * the receipt of this value in one savepoint, so an accepted text and the
 * document it came from can never disagree.
 */
export type AcceptedInput = Omit<ChangesetInput, 'revisions'> & {
  readonly revisions: readonly StoredRevisionInput[];
  readonly documents: readonly DocumentWrite[];
  /** The saves of the request that the workspace held before it. */
  readonly held?: HeldSaves | null;
  readonly appAccess?: AppAccessChange | undefined;
  /** The server made this changeset to update links. No request can say so. */
  readonly linkUpdate?: boolean;
  /**
   * The rename of a tag that this changeset does or undoes in one note. What a
   * rename pays is the room of its undo in a full account. No request can say
   * so.
   */
  readonly tagRename?: {
    readonly renameId: string;
    readonly action: 'rename' | 'undo';
  };
};

/**
 * The saves of one request that the workspace already holds.
 *
 * `order` names every revision of the request, so the answer keeps its order.
 * `cursor` is the commit that stored the newest held save, which is the cursor
 * of an answer that writes no new revision.
 */
export type HeldSaves = {
  readonly order: readonly string[];
  readonly revisions: readonly AcceptedRevision[];
  readonly cursor: string;
  readonly appAccess?: AppAccessChange | undefined;
};

/**
 * A stable domain failure code.
 *
 * Each code is an expected outcome of a valid request, so a caller can map it
 * to a documented problem response. An infrastructure failure is not a domain
 * error; see `OperationalError` in `./ports.ts`.
 *
 * `invalid_content` means that submitted content does not match its declared
 * digest. Storage checks this, because a wrong digest would attach a revision
 * to bytes that the client never sent.
 *
 * `snapshot_required` means that a snapshot expired, is unknown, was
 * invalidated by a purge, or that a sync cursor predates the retained event
 * window. The client starts a fresh snapshot and keeps its local work.
 *
 * `history_replaced` means that a sync cursor belongs to a history that the
 * server no longer has, because its database came back from a backup. The
 * client starts a fresh snapshot and keeps its local work.
 *
 * `unsupported_version` means that the client asked for a sync protocol
 * version that this server does not serve. The request changes nothing.
 *
 * `epoch_mismatch` means that the note holds another generation of its
 * document, so the identities of the save say nothing about it. The device
 * reads the current document and saves again.
 *
 * `unseen_work` means that a deletion would hide text work that the device
 * has not seen, so the deletion is refused and the device reads the text
 * first.
 *
 * `in_trash` means that a save has new text for a note that is in Trash. Only
 * a restore brings a note back, so the save is refused and the device keeps
 * its text until then.
 *
 * `document_malformed`, `document_dependency_missing`, `document_unsupported`
 * and `document_too_large` are the refusals of one update: bytes that are not
 * an update, work that names an insertion or a deletion the document lacks,
 * work that writes anything other than the text of the note, and work that
 * passes a bound. `document_too_complex` means that the work needs too much
 * computing to join the note, or that the changeset needs too much together.
 * Each leaves the accepted state exactly as it was.
 *
 * `published_link_unavailable` is the one refusal of the reader path of a
 * published link. A link that never existed, a revoked link, an expired link
 * and a wrong password all take it, so the answer states nothing about the
 * link. `publications/errors.ts` holds the one value that carries this code.
 *
 * `note_too_large`, `note_too_deep`, `note_too_many_marks` and
 * `note_too_many_cells` mean that the Markdown of a note is above a fixed
 * limit of the Markdown package, so the note cannot be read as Markdown.
 * Storage reports them when it indexes an accepted revision.
 *
 * `too_many_files` means that one changeset would rewrite more files than
 * `maxFilesPerChangeset` allows. It is its own code and not `invalid_graph`,
 * because the revisions are a valid change of the stored history and the only
 * problem is how many of them there are. A folder rename is the operation
 * that reaches the limit, and the person can act on it by moving fewer notes
 * at a time. A purge takes the same limit, because one purge is one commit of
 * the sync feed.
 *
 * `last_administrator` refuses a change that leaves the installation with no
 * enabled administrator. `invitation_invalid` refuses an expired, a revoked and an
 * unknown invitation alike, so the answer states nothing about the invitation.
 * `invitation_used` refuses the token of an invitation that made an account. `account_exists` refuses an invitation to an
 * address that already signs in. `open_registration_unavailable` refuses the open
 * policy while the installation lacks a part that the policy needs.
 * `password_breached` refuses a new password that the breach service lists.
 * `registration_closed` refuses an open sign-up while the policy is not open, and
 * `verification_invalid` is the one refusal of a verification link. `proof_invalid`
 * refuses a sign-up whose proof of work does not count, and `human_check_failed`
 * refuses a sign-up whose Turnstile token does not pass. `sign_ups_paused` refuses a
 * sign-up while the server cannot send its message, because the mail quota is used
 * or the mail service does not take the message. `consent_required` refuses a sign-up or a consent that does not name
 * the current versions of the legal documents.
 *
 * `tag_rename_open` refuses a rename of a tag while another one of the workspace
 * is not complete. `tags_unread` refuses it while the server did not read the
 * tags of each note yet, and `tag_rename_limit` while the workspace has too many
 * renames that can still be undone. `tag_rename_newer` refuses an undo until a
 * newer rename of the same tag is undone, and `tag_rename_storage` one that
 * needs more than its rename paid while the account is full.
 *
 * `heading_not_found` refuses lines for a section when its heading is not in the
 * note one time.
 *
 * `account_locked` refuses an operation of a locked account that is not on its
 * list, and a write to a workspace whose owner is locked. `controls_changed`
 * refuses a write of the controls of an account whose revision is not the one
 * that the writer read.
 */
/**
 * The domain codes of a note over a limit of the Markdown grammar, each the
 * cause of its own message. This is the one list: the server maps each limit to
 * one of them, the problem of a refused note names one in `noteRefusal`, and a
 * device keeps it with a parked save.
 */
export const noteRefusals = [
  'note_too_large',
  'note_too_deep',
  'note_too_many_marks',
  'note_too_many_cells',
] as const;

/** One cause of a refused note; see {@link noteRefusals}. */
export type NoteRefusal = (typeof noteRefusals)[number];

/** Whether a value is one of {@link noteRefusals}, as a boundary reads it. */
export function isNoteRefusal(value: unknown): value is NoteRefusal {
  return noteRefusals.some((refusal) => refusal === value);
}

export type DomainErrorCode =
  | 'api_key_limit'
  | 'last_workspace'
  | 'workspace_deleted'
  | 'workspace_id_taken'
  | 'forbidden'
  | 'stale_head'
  | 'path_conflict'
  | 'read_only_folder'
  | 'read_only_folder_limit'
  | 'invalid_path'
  | 'invalid_graph'
  | 'invalid_content'
  | 'heading_not_found'
  | 'too_many_files'
  | 'quota'
  | 'managed_quota'
  | 'purged'
  | 'mutation_reused'
  | 'snapshot_required'
  | 'history_replaced'
  | 'unsupported_version'
  | 'epoch_mismatch'
  | 'unseen_work'
  | 'in_trash'
  | 'document_malformed'
  | 'document_dependency_missing'
  | 'document_unsupported'
  | 'document_too_large'
  | 'document_too_complex'
  | NoteRefusal
  | 'published_link_unavailable'
  | 'not_found'
  | 'last_administrator'
  | 'member_limit'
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
  | 'theme_limit'
  | 'setting_locked'
  | 'setting_required'
  | 'legal_document_unfinished'
  | 'mail_password_required'
  | 'account_locked'
  | 'controls_changed'
  | 'hosted_plan_writer_fenced'
  | 'scheduled_removal_disabled'
  | 'tag_rename_open'
  | 'tag_rename_limit'
  | 'tag_rename_newer'
  | 'tag_rename_storage'
  | 'tags_unread';

/**
 * A domain failure and the files it refers to.
 *
 * `fileIds` names the files that a caller must show or resolve. It is empty
 * when the failure has no file, for example a denied permission check. The
 * error carries no note content and no path, so it is safe to log.
 */
export type DomainError = {
  readonly code: DomainErrorCode;
  readonly fileIds: readonly string[];
  readonly freePlaces?: number;
};

/**
 * The result of a domain operation.
 *
 * Expected failures are returned, not thrown. An exception in this package
 * means a defect or an infrastructure failure.
 */
export type Result<T> =
  | { readonly ok: true; readonly value: T }
  | { readonly ok: false; readonly error: DomainError };

/** Wraps a successful value. Use `ok(undefined)` for a `Result<void>`. */
export function ok<T>(value: T): Result<T> {
  return { ok: true, value };
}

/** Wraps a domain failure. `fileIds` stays empty when no file is involved. */
export function fail<T>(
  code: DomainErrorCode,
  fileIds: readonly string[] = [],
): Result<T> {
  return { ok: false, error: { code, fileIds: [...fileIds] } };
}
