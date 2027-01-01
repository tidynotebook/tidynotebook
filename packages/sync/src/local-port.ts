/**
 * The local persistence port.
 *
 * The sync package owns these interfaces; `@tidynotebook/storage-browser`
 * implements them with IndexedDB, and the web application connects the two.
 * Nothing here imports a browser database, so the rules and the record shapes
 * stay testable without one.
 *
 * Every private record belongs to one partition: the server origin, the
 * account, and the workspace. The design requires that partition, because one
 * browser profile can hold several accounts of several installations and one
 * account must never read the records of another. A `LocalStore` is opened for
 * one server origin, so `Draft` and `QueueEntry` name only the account and the
 * workspace; the store adds its own origin to every row it writes.
 *
 * Local browser data is not a backup. It is the working copy of one device.
 */
import type {
  AcceptedChangeset,
  ChangesetInput,
  FileVersion,
  NoteRefusal,
  FrozenTaskItem,
  TaskFeedRecord,
} from '@tidynotebook/core';
import type { FailedTries } from './failed-tries.ts';
import type { LocalSearchFile } from './note-index.ts';

/**
 * The partition of one set of private local records.
 *
 * `serverOrigin` is the origin of the installation, for example
 * `https://notes.example.com`. It is part of every key, so two installations
 * in one browser profile cannot mix their records.
 */
export type Partition = {
  readonly serverOrigin: string;
  readonly accountId: string;
  readonly workspaceId: string;
};

/**
 * The reserved workspace identifier of a value that belongs to the account
 * rather than to one workspace, for example the theme choice.
 *
 * An IndexedDB key cannot be `null`, so the partition keeps three parts and
 * this value fills the workspace part. It is not a valid UUID, so it cannot
 * collide with a real workspace.
 */
export const accountWide = '';

/**
 * The working text of one open editor.
 *
 * Each open editor of one file gets its own `workingCopyId`, so two tabs on
 * one file never write to one draft record. `baseRevisionId` is the accepted
 * revision the editor started from, or `null` for a file that the server has
 * not accepted yet. `sequence` increases with every save of that working copy,
 * so a late write cannot overwrite a newer one.
 *
 * A draft is mutable and coalesced. A checkpoint is not.
 */
export type Draft = {
  readonly accountId: string;
  readonly workspaceId: string;
  readonly workingCopyId: string;
  readonly fileId: string;
  readonly baseRevisionId: string | null;
  readonly text: string;
  readonly path: string;
  /**
   * The path that the editor last knew from the store. A move can reach the
   * store before the editor, so `path` states only a name that differs from
   * this one, and the store keeps the rest of its own path. A writer that means
   * its whole path leaves this out.
   */
  readonly knownPath?: string | undefined;
  readonly deleted: boolean;
  readonly sequence: number;
  /**
   * The state vector of the document that `text` was read from, or absent.
   *
   * The open of a note takes the text of its document when that document
   * covers this vector, so a draft that lags its document never becomes work.
   * The editor states it only after the document took every change that it
   * names, because a state vector does not count a deletion. A writer with no
   * document, and an editor whose local write failed, leave it out.
   */
  readonly documentVector?: Uint8Array | null | undefined;
  /**
   * The state vector of the document of the editor, when `documentVector` is
   * absent because a local write failed. The open of a note offers a choice
   * when the document holds insertions that this vector does not name, because
   * the text of the draft would remove them.
   */
  readonly seenVector?: Uint8Array | null | undefined;
  /**
   * The document of the editor, stated with `seenVector`. The store keeps it
   * until the stored document has all of it, also when a later write of the
   * same draft does not state it.
   */
  readonly work?: DraftWork | null | undefined;
};

/** Work for the stored document of one generation. */
export type DraftWork = { readonly epoch: number; readonly bytes: Uint8Array };

/**
 * Where one queued mutation stands.
 *
 * `conflict` means that the server refused the mutation for good and that the
 * body is kept for the person to place again.
 */
export type QueueState = 'pending' | 'sending' | 'conflict';

/**
 * One mutation that waits for the server.
 *
 * `input` is fixed once the entry exists. The design requires that a sent
 * mutation cannot change its identity or its body, so a retry after a lost
 * answer repeats the same operation instead of writing a second one.
 * `digest` is the request digest, frozen when the entry is first sent.
 */
export type QueueEntry = {
  readonly accountId: string;
  readonly input: ChangesetInput;
  readonly state: QueueState;
  readonly digest: string | null;
  readonly errorCode: string | null;
  /** Absent while the server never failed to process this mutation. */
  readonly failed?: FailedTries;
};

/**
 * A queued save of release 0.4 that waits for placement.
 *
 * It holds text rather than work on a document, so it cannot be sent as it
 * is. `sending` means release 0.4 froze `digest` and may have sent it, so the
 * engine asks for its receipt before the store changes it.
 */
export type LegacySave = {
  readonly mutationId: string;
  readonly state: 'pending' | 'sending' | 'conflict';
  readonly digest: string | null;
};

/** What the server knows about one moved save that release 0.4 sent. */
export type LegacyReceipt =
  /** The server accepted exactly this request. It is not sent again. */
  | { readonly kind: 'accepted'; readonly result: AcceptedChangeset }
  /** The server holds no receipt, so the save is unsent work. */
  | { readonly kind: 'absent' }
  /** The identity belongs to another request, so this one is kept aside. */
  | { readonly kind: 'other-request' };

/**
 * Content-free notice that durable local state changed.
 *
 * `conflict` names a change of the Needs attention list: a save the server
 * refused for good, or a recovery copy that was kept or removed. `review`
 * names a Review of the note that was recorded or cleared. `document` names
 * local work that an open editor wrote into the document of a note, and
 * nothing else: no path, no head and no file list changed.
 *
 * `fileId` is `null` when the change can concern any file of the workspace,
 * such as a snapshot or a feed page that wrote many files in one
 * transaction.
 */
export type LocalChange = {
  readonly accountId: string;
  readonly workspaceId: string;
  readonly fileId: string | null;
  readonly kind:
    | 'draft'
    | 'task'
    | 'queue'
    | 'file'
    | 'document'
    | 'purge'
    | 'conflict'
    | 'review'
    | 'cursor'
    | 'reset';
  /**
   * The working copy whose document work a `document` change carries, or
   * absent. An open editor skips the change it wrote itself and joins every
   * other, of this tab or of another.
   */
  readonly writer?: string | undefined;
  readonly accessReset?: 'viewer' | 'removed';
  /**
   * Present on the `reset` of a server that went back to an earlier state. The
   * notes stay on this device, and an open editor opens its note again.
   */
  readonly isRestored?: true;
  /**
   * Set on a `queue` change that only says that a save is on its way. It
   * brings no new work, so it does not wake the engine.
   */
  readonly sending?: true;
  /**
   * Set on a `file` change of a note that another device brought back from
   * Trash. Its words that no version holds can go to the server now.
   */
  readonly restored?: true;
};

/** The stored sync worker lease. */
export type LeaseState = {
  readonly ownerId: string;
  /** Milliseconds since the Unix epoch, on the clock of the device. */
  readonly expiresAt: number;
  /**
   * Whether the browser can tell that the page of the owner ended. A lease
   * without it lasts until its end time.
   */
  readonly provable: boolean;
};

/** What the reads of a snapshot told about the server. */
export type SnapshotFacts = {
  /** The mark of the cursor of the snapshot, when the server gave one. */
  readonly mark?: string | undefined;
  /** Whether the server went back to an earlier state. */
  readonly isRestored?: boolean;
  /** The accepted revisions of this device that the server does not know. */
  readonly lostRevisions?: ReadonlySet<string>;
};

/** One file as it must appear in local navigation. */
export type LocalFileSummary = {
  readonly fileId: string;
  readonly path: string;
  readonly kind: LocalFileKind;
  readonly deleted: boolean;
  readonly updatedAt: string;
  readonly acceptedHeadRevisionId: string | null;
  readonly localHeadRevisionId: string | null;
  readonly localOnly: boolean;
};

/** The files of one workspace as one read of this device found them. */
export type LocalWorkspaceFiles = {
  readonly files: readonly LocalFileSummary[];
  readonly heldPaths: readonly HeldPath[];
  readonly synced: boolean;
};

/**
 * What the last list of the server said about one note. The feed carries no
 * dates, and `updatedAt` of a local file is when this device received it.
 */
export type ListedDates = {
  readonly fileId: string;
  readonly headRevisionId: string | null;
  readonly createdAt: string;
  readonly updatedAt: string;
};

/** Durable save facts for one file only. */
export type FileSaveSnapshot = {
  readonly fileId: string;
  /**
   * The path the store holds for the file, or `null` when it holds none.
   *
   * The open editor reads it rather than keeping a path of its own, so a move
   * from any surface reaches it. The value is read after a write of that
   * editor commits, so it is never older than what the editor last wrote.
   */
  readonly path: string | null;
  /**
   * Whether the newest state of the file on this device is a tombstone.
   *
   * The open editor reads it, so a note that the sidebar or another device
   * moved to Trash cannot be brought back by the next save of an editor that
   * still believed it was live.
   */
  readonly deleted: boolean;
  readonly latestDraftSequence: number | null;
  readonly latestMutationId: string | null;
  readonly queueState: QueueState | null;
  readonly acceptedHeadRevisionId: string | null;
  /**
   * Whether the server has the file in Trash, or gets its deletion from this
   * device first. A restore of this device can wait, and `deleted` is then
   * false.
   */
  readonly awaitsRestore: boolean;
  readonly localHeadRevisionId: string | null;
  readonly hasUncheckpointedDraft: boolean;
};

/**
 * One queued mutation that the server refused for good.
 *
 * The Needs attention list reads these. The body is kept, so the person can
 * place the text again or discard it.
 */
export type LocalConflict = {
  readonly accountId: string;
  readonly fileId: string;
  readonly mutationId: string;
  readonly input: ChangesetInput;
  readonly errorCode: string | null;
};

/**
 * One locally created revision.
 *
 * Every field except `accepted` is immutable. A checkpoint names one state of
 * one file for as long as it is stored, and acknowledgment only records that
 * the server took it. Nothing rewrites `parents`, so the local graph stays
 * stable while work is pending.
 */
export type CheckpointRecord = {
  readonly serverOrigin: string;
  readonly accountId: string;
  readonly workspaceId: string;
  readonly revisionId: string;
  readonly fileId: string;
  /** The editor that created it. */
  readonly workingCopyId: string;
  /** Zero identifiers for a first revision, one otherwise. */
  readonly parents: readonly string[];
  readonly path: string;
  readonly deleted: boolean;
  /** The content digest, which names the row in the content table. */
  readonly digest: string;
  /** A named checkpoint carries a message; an automatic one does not. */
  readonly message: string | null;
  readonly clientTime: string;
  /** The mutation that submits this checkpoint. */
  readonly mutationId: string;
  /** Set when the server acknowledged the mutation. */
  readonly accepted: boolean;
};

/** Whether a file holds Markdown or an attachment. */
export type LocalFileKind = 'note' | 'attachment';

/**
 * One file that moves, with the path it moves to.
 *
 * A folder is not a stored object, so a folder move is a set of these. The
 * path carries the one `.md` suffix, as every stored note path does.
 */
export type FileMove = {
  readonly fileId: string;
  readonly toPath: string;
  /**
   * The file moves only from one of these paths. Absent, from each path. When
   * one file of a set is at another path, no file of the set moves.
   */
  readonly from?: readonly string[];
};

/** A new name that an editor gave a note, which no write confirmed. */
export type UnconfirmedName = {
  readonly accountId: string;
  readonly workspaceId: string;
  readonly fileId: string;
  readonly path: string;
  /** The paths that this device can hold while the name is not there. */
  readonly from: readonly string[];
};

/**
 * What a caller supplies to keep pending work after access ends.
 *
 * The store adds the partition, the identifier, and the creation time, so
 * the caller names only the file and the reason it was preserved.
 */
export type RecoveryInput = {
  readonly fileId: string;
  readonly path: string;
  readonly text: string;
  readonly reason: RecoveryReason;
  /** The server answer code that refused the save, when there was one. */
  readonly code?: string | null;
  /** The limit of the grammar that refused the note, when it was one. */
  readonly noteRefusal?: NoteRefusal | null;
  /** The parked queue entry this text came from, when there is one. */
  readonly mutationId?: string | null;
  readonly recoveryId?: string;
  readonly createdAt?: string;
};

/** The pin state of one attachment digest inside one workspace. */
export type AttachmentPin = {
  readonly digest: string;
  readonly pinned: boolean;
};

/**
 * What this device knows about one file.
 *
 * The record mirrors accepted server metadata and adds the local head. The
 * accepted head is what the server last confirmed, and it is the value that a
 * submission puts in `expectedHeads`. The local head is the newest checkpoint
 * this device created; it stays ahead of the accepted head while work is
 * pending, and it never moves backwards on acknowledgment.
 */
export type LocalAcceptedFile = {
  readonly serverOrigin: string;
  readonly accountId: string;
  readonly workspaceId: string;
  readonly fileId: string;
  readonly path: string;
  readonly kind: LocalFileKind;
  /** The accepted head, or `null` when the server has no revision of it. */
  readonly acceptedHeadRevisionId: string | null;
  /** The content digest of the accepted head, when it is known. */
  readonly acceptedHeadDigest: string | null;
  /**
   * The live path that the server holds for the file: the path of the
   * accepted head, or `null` when there is no accepted head or it is a
   * tombstone. `path` is the newest path of this device, which an unsent or a
   * parked save can hold apart from it.
   */
  readonly acceptedPath: string | null;
  /** The newest local checkpoint, or `null` when none exists. */
  readonly localHeadRevisionId: string | null;
  readonly deleted: boolean;
  readonly updatedAt: string;
  /**
   * When the server accepted the revision, as a snapshot stated it. Only a
   * snapshot writes it, so `updatedAt` states another time as soon as any
   * later work moves the row.
   */
  readonly acceptedAt?: string | null | undefined;
  /**
   * Whether a full download left the note out while a save of it waited. A save
   * that the server accepted before that download then says that the note is in
   * Trash or deleted for good.
   */
  readonly isLeftOut?: boolean;
  /**
   * The name that the server has for a note in Trash. `path` can state another
   * one, of work of this device that waits or that the server did not take.
   */
  readonly trashPath?: string;
};

/**
 * One path that the server holds or may hold, with the file that holds it.
 *
 * A file can hold more than one: its path on this device, its accepted path,
 * the path of a queued save, and the path of a kept text.
 */
export type HeldPath = {
  readonly fileId: string;
  readonly path: string;
};

/**
 * One Markdown note that is ready to open from local storage.
 *
 * `text` is what the editor opens. A draft of this device wins over the
 * accepted head, because only an explicit Save creates a server version.
 *
 * `stale` states that the draft was written over an older accepted head and
 * that its text differs from the current one. The caller then holds both
 * texts: `text` is the draft of this device, and `acceptedText` is the
 * current accepted head. The person chooses; nothing is dropped silently.
 */
export type LocalCachedNote = {
  readonly fileId: string;
  readonly path: string;
  readonly text: string;
  /** Stored draft text, before a newer document supplies the display text. */
  readonly draftText?: string | undefined;
  readonly deleted: boolean;
  /** Reuses the newest draft instead of opening a second working copy. */
  readonly workingCopyId?: string | undefined;
  /** Continues the reused draft sequence so later writes stay monotonic. */
  readonly sequence: number;
  /** The local parent that the next checkpoint must name. */
  readonly baseRevisionId: string | null;
  /** A draft over an older accepted head whose text differs from it. */
  readonly stale: boolean;
  /** The current accepted head text, present only for a stale draft. */
  readonly acceptedText: string | null;
  /** The path of the current accepted head, when it is known. */
  readonly acceptedPath: string | null;
  /** The current accepted head revision, when the server confirmed one. */
  readonly acceptedRevisionId: string | null;
  /**
   * The document of the note, from the same read as `text`, or `null`.
   *
   * An editor opens from this pair. A document read apart from its text can
   * hold work that arrived between the two reads, and the open would then
   * write that difference as new work. A note that no draft leads, and a draft
   * whose document holds every change that the draft saw, give the text of that
   * document: the editor writes each key to the document before any draft.
   */
  readonly document: NoteDocument | null;
  /**
   * Whether the document holds work of this device that no version holds.
   *
   * The editor writes each key to the document before any draft, so a page
   * that ends directly after a key leaves work that no draft names. The next
   * open must create a version of it with no new key. Work of another device
   * and a text that differs from the head are not such work.
   */
  readonly unversioned: boolean;
};

/** A note whose document holds words that no version holds. */
export type WaitingWords = {
  readonly fileId: string;
  /**
   * Whether the next start of the app sends them. Words that a Discard left
   * wait for an open of the note, and so do words of an earlier release that
   * did not mark them. Words of a note in Trash wait for a restore.
   */
  readonly sendsAtStart: boolean;
};

/**
 * Immutable content, addressed by its digest inside one partition.
 *
 * Markdown carries `text`. An attachment carries `bytes`. Exactly one of the
 * two is set, which the validator checks.
 */
export type LocalContent = {
  readonly serverOrigin: string;
  readonly accountId: string;
  readonly workspaceId: string;
  readonly digest: string;
  readonly text: string | null;
  readonly bytes: Blob | null;
  readonly size: number;
};

/** The stored outcome of one acknowledged mutation. */
export type LocalReceipt = {
  readonly serverOrigin: string;
  readonly accountId: string;
  readonly workspaceId: string;
  readonly mutationId: string;
  readonly revisionIds: readonly string[];
  readonly cursor: string;
  readonly acknowledgedAt: string;
};

/** The commit ordered position this device has consumed. */
export type LocalCursor = {
  readonly syncVersion?: number;
  readonly serverOrigin: string;
  readonly accountId: string;
  readonly workspaceId: string;
  readonly cursor: string;
  readonly updatedAt: string;
  /**
   * When a read of the feed last came back empty, which proves that this
   * device held every change of the server at that time.
   */
  readonly currentAt?: string;
  /**
   * The mark that the server gave with `cursor`. The server compares it with
   * its own history, so a device sees that the server went back to a backup.
   * Absent when the server gave none.
   */
  readonly mark?: string;
};

/**
 * One downloaded workspace snapshot, staged before it becomes usable.
 *
 * Task 11 owns staging and activation. The table exists here so the schema
 * does not change when that task lands, and so a partly downloaded snapshot
 * is already separated from local drafts.
 */
export type StagedSnapshot = {
  readonly syncVersion?: number;
  readonly taskCount?: number;
  readonly serverOrigin: string;
  readonly accountId: string;
  readonly workspaceId: string;
  readonly token: string;
  readonly revisionIds: readonly string[];
  readonly cursor: string;
  readonly state: 'staging' | 'complete' | 'active';
  readonly createdAt: string;
  /**
   * The engine that staged the plan, or `null` for a plan of an earlier
   * release. Only its owner, or anyone for a plan with none, takes over the
   * revisions of a plan that never activated.
   */
  readonly owner?: string | null | undefined;
  /** The stored cursor before the server made the snapshot, or `null`. */
  readonly baseCursor?: string | null | undefined;
  /**
   * The files of the plan that the device held at the staging, so no body of
   * them is staged. Activation compares them with the rows again.
   */
  readonly heldFiles?: readonly HeldFile[];
};

/** One file that a snapshot plan left to the rows of the device. */
export type HeldFile = {
  readonly revisionId: string;
  readonly digest: string | null;
  /** The path that the server holds, or `null` for a deleted file. */
  readonly path: string | null;
};

/** One file as the page of a snapshot states it. */
export type SnapshotFile = {
  readonly fileId: string;
  readonly revisionId: string;
  readonly path: string;
  readonly fileKind: LocalFileKind;
  readonly deleted: boolean;
};

/**
 * One file revision downloaded as part of a staged snapshot.
 *
 * `text` carries Markdown bodies. It is `null` for an attachment revision,
 * whose bytes are fetched on use, and for a tombstone, which carries none.
 */
export type SnapshotRevision = {
  readonly token: string;
  readonly revisionId: string;
  readonly fileId: string;
  readonly path: string;
  readonly kind: LocalFileKind;
  readonly deleted: boolean;
  readonly digest: string;
  readonly text: string | null;
  /**
   * The whole document of the note, or `null` for an attachment revision.
   *
   * A device that joins by snapshot needs the document itself, not only the
   * text: without it the first save of that device would carry a document of
   * its own and merge as two texts rather than one.
   */
  readonly document: Uint8Array | null;
  /** The generation of that document, or `null` for an attachment. */
  readonly epoch: number | null;
  /**
   * When the server accepted the revision, or `null` when the answer did not
   * state it. The file keeps this instant, so a snapshot does not make every
   * note read as changed when it arrived.
   */
  readonly serverTime: string | null;
};

/** The document of one note on this device, with its generation. */
export type NoteDocument = {
  readonly bytes: Uint8Array;
  readonly epoch: number;
  /**
   * Work of a draft that the stored document lacks, when the text of the read
   * holds it. The open joins it, and the editor writes it to the store.
   */
  readonly work?: Uint8Array | undefined;
};

/**
 * Where the text work of one checkpoint comes from.
 *
 * `document`: an open editor wrote every change into the document of the
 * note already. The checkpoint freezes that document and takes its text, and
 * it never writes the text of the draft into it. That text can lag the
 * document, and a diff of it would write a revert or a second copy of remote
 * work as work of this device. `epoch` is the generation of the document
 * that the editor holds. A stored document of another generation holds none
 * of its work, so the checkpoint is refused as `stale`. `wasStored` has the
 * meaning that it has in `mergeNoteWork`.
 *
 * `text`: a writer with no open document, such as a new note or a text that
 * a person places, so the checkpoint writes the text into the document.
 */
export type CheckpointSource =
  | {
      readonly kind: 'document';
      readonly epoch: number;
      readonly wasStored?: boolean;
    }
  | 'text';

/** One parked save of one note, with the kept text that shows it. */
export type ParkedSaveKey = {
  readonly mutationId: string;
  readonly fileId: string;
  readonly recoveryId: string;
};

/**
 * The work of one parked save, as a Retry sends it again.
 *
 * `deletion` moves the note to Trash. `restore` brings it back. `name` gives the note a path and has no
 * text work. `document` is text work that the document of the note holds. A
 * Retry of these two saves the document as it stands, with every later word,
 * and `epoch` is its generation. `text` is work that the document lacks, so
 * only the kept text has it. `gone` means that the queue does not hold the
 * save any more, but this device has the note, which can have later words.
 * `trashed` means that the note is in Trash on this device and takes no new
 * version. A Retry then writes nothing. A note that only another device deleted
 * is live here, and its work goes to the server as for each other live note.
 */
export type ParkedWork =
  | { readonly kind: 'deletion' | 'restore' }
  | { readonly kind: 'name' | 'document'; readonly epoch: number }
  | { readonly kind: 'text' | 'gone' | 'trashed' };

/**
 * One note that a screen read from the server, ready to cache.
 *
 * A device that opens a note it has not received yet reads it over HTTP. The
 * store keeps that read, so every later action on the note starts from a local
 * row instead of from nothing. Without it a save, a move, or a deletion would
 * name a create precondition for a file the server already has.
 */
export type ServerNote = {
  readonly fileId: string;
  readonly path: string;
  readonly kind: LocalFileKind;
  readonly revisionId: string;
  readonly digest: string;
  readonly text: string;
  /**
   * The document of the note at that revision, or `null` for an attachment.
   *
   * The device keeps it, so the editor it opens next starts from the document
   * of the workspace. A device that started a document of its own would hold
   * characters that the server never saw.
   */
  readonly document?: Uint8Array | null | undefined;
  /** The generation of that document, or `null`. */
  readonly epoch?: number | null | undefined;
};

/**
 * One file change read from the ordered change feed.
 *
 * `file` is `null` for a membership record, which advances the cursor
 * without touching file metadata.
 */
export type RemoteFileChange = {
  readonly fileId: string;
  readonly revisionId: string;
  readonly path: string;
  readonly fileKind: LocalFileKind;
  readonly deleted: boolean;
  readonly digest: string;
  /**
   * The accepted work of a note, which the device applies to the document it
   * holds. `update` carries the work that follows the state the device already
   * had, and `document` carries a whole document, which a new generation and a
   * snapshot both send. A record of an attachment has none.
   */
  readonly document: ServerDocumentWork | null;
  /** The text of an attachment change, which is always null. */
  readonly text: string | null;
};

/** The accepted document work of one note, as the feed states it. */
export type ServerDocumentWork = {
  readonly kind: 'update' | 'document';
  readonly bytes: Uint8Array;
  readonly epoch: number;
  /**
   * The state of the document at the server after an `update`. A device that
   * lacks a part of it missed earlier work.
   */
  readonly stateVector?: Uint8Array | null;
};

/**
 * One applied position of the ordered change feed.
 *
 * `file` is `null` for a membership record, which advances the cursor
 * without touching file metadata, and for a permanent deletion, which has no
 * revision left to name. `purgedFileId` names the file of such a deletion, so
 * the local cache can forget it.
 */
export type RemoteChange = {
  readonly taskRecord?: TaskFeedRecord;
  readonly file: RemoteFileChange | null;
  /** The file that a permanent deletion removed, or `null`. */
  readonly purgedFileId: string | null;
  /** The commit of the record. The records of one commit share it. */
  readonly cursor?: string;
};

/**
 * One stored setting.
 *
 * `workspaceId` is `accountWide` for a setting that belongs to the account.
 */
export type Preference = {
  readonly serverOrigin: string;
  readonly accountId: string;
  readonly workspaceId: string;
  readonly name: string;
  readonly value: string;
};

/**
 * Why pending work was moved into the recovery area.
 *
 * `save_refused` covers every save the server can never accept. Its `code`
 * names the server answer, so the interface can explain the cause in words.
 * An unknown code stays valid: the interface falls back to one general
 * sentence rather than refusing the record.
 *
 * `stale_draft` is text a person left behind on purpose: the draft of this
 * device was written over an older version, and the person took the newer
 * server text instead. The old text is kept so the choice is reversible.
 */
export type RecoveryReason =
  'purged' | 'sign_out' | 'save_refused' | 'stale_draft';

/**
 * Pending work that the server can no longer accept.
 *
 * A purge and a sign-out keep the user's text for clipboard copying or
 * explicit removal, bound to the account that wrote it.
 */
export type RecoveryRecord = {
  readonly serverOrigin: string;
  readonly accountId: string;
  readonly workspaceId: string;
  readonly recoveryId: string;
  readonly fileId: string;
  readonly path: string;
  readonly text: string;
  readonly reason: RecoveryReason;
  /** The server answer code that refused the save, or `null`. */
  readonly code: string | null;
  /**
   * The limit of the Markdown grammar that refused the note, or `null`: for
   * another refusal, another reason, and a record kept before the device stored
   * the cause.
   */
  readonly noteRefusal: NoteRefusal | null;
  /** The parked queue entry this text came from, or `null`. */
  readonly mutationId: string | null;
  readonly createdAt: string;
};

/**
 * The event that makes one note offer Review on this device.
 *
 * `merge` is a save of this device that joined work the device had not seen.
 * `revisionId` names the exact checkpoint of that save, so a later draft or a
 * later save cannot become the base of the comparison. `recovery` is earlier
 * work that the upgrade kept aside because it could not join the note.
 * `recoveryId` names that kept text in the recovery area.
 */
export type ReviewCause =
  | { readonly kind: 'merge'; readonly revisionId: string }
  | { readonly kind: 'recovery'; readonly recoveryId: string };

/**
 * One Review that waits on this device.
 *
 * The record lives on this device only, so opening or dismissing it on one
 * device leaves every other device as it is. `text` is the text that the
 * event keeps, the checkpoint of the save or the kept text, read in the same
 * transaction as the event. It is `null` when this device no longer holds it.
 */
export type ReviewRecord = {
  readonly reviewId: string;
  readonly fileId: string;
  readonly cause: ReviewCause;
  readonly text: string | null;
  readonly createdAt: string;
};

/**
 * Why a local write failed.
 *
 * - `aborted`: the transaction did not commit. Nothing was written.
 * - `quota`: the browser refused the write for lack of space.
 * - `unavailable`: the database is closed, blocked, or absent.
 * - `corrupt`: a stored record does not match its schema, or the stored
 *   schema version is one this application cannot read.
 * - `stale`: the caller supplied a working copy that is older than the
 *   stored one. Nothing was written, so the newer text stays intact.
 */
export type LocalStorageErrorKind =
  'aborted' | 'quota' | 'unavailable' | 'corrupt' | 'stale';

/**
 * A typed local persistence failure.
 *
 * The caller keeps its in-memory buffer, shows Save failed, and stops claiming
 * persistence. It must not discard the text and must not reload the page.
 * The message names no note text and no path, so it is safe to log.
 */
export class LocalStorageError extends Error {
  readonly kind: LocalStorageErrorKind;

  constructor(
    kind: LocalStorageErrorKind,
    detail: string,
    options?: { readonly cause?: unknown },
  ) {
    super(
      `Tidy Notebook local storage ${kind}: ${detail}`,
      options?.cause === undefined ? {} : { cause: options.cause },
    );
    this.name = 'LocalStorageError';
    this.kind = kind;
  }
}

/** Whether a thrown value is a local persistence failure. */
export function isLocalStorageError(
  value: unknown,
): value is LocalStorageError {
  return value instanceof LocalStorageError;
}

/**
 * Local persistence for one server origin.
 *
 * Every method is partition bound: the caller names the account, and the
 * workspace comes from the record or from the argument. A method never reads
 * or writes outside that partition.
 *
 * Every method rejects with a `LocalStorageError` when the browser database
 * fails. No method returns a partial result.
 */
export type AccessRecoveryCopy = {
  readonly identity: string;
  readonly path: string;
  readonly text: string;
  /** The change of a to-do that `text` holds, so a person can read it. */
  readonly task?: import('./task-queue.ts').QueuedTaskCommand;
};

export type LocalStore = {
  readonly tasks: import('./task-queue.ts').TaskQueueStore;
  /** The origin this store belongs to. */
  readonly serverOrigin: string;

  /**
   * The device identity that submissions carry.
   *
   * It is stored with the database, so it survives a restart and a mutation
   * retry keeps naming the same device.
   */
  readonly deviceId: string;

  /** Subscribes to committed local changes. */
  subscribe(listener: (change: LocalChange) => void): () => void;

  /**
   * Writes the working text of one editor in one transaction.
   *
   * The design's target is at most 150 ms after input. A write with a lower
   * `sequence` than the stored one is ignored, so a late save cannot undo a
   * newer one. `wasStored` states that this device held the document of the
   * note. When the document and the cursor of the workspace are both missing,
   * the data of the account left this device and the draft is refused as
   * `stale`. A note that only itself was deleted for good keeps its cursor, so
   * its last words are still stored.
   */
  saveDraft(draft: Draft, wasStored?: boolean): Promise<void>;

  /**
   * The text of one local revision, or `null` when this device holds none.
   *
   * A save carries work and not text, so the text of a refused save comes
   * from the checkpoint that froze it. The Needs attention list and a
   * recovered note both read it.
   */
  readRevisionText(
    accountId: string,
    workspaceId: string,
    revisionId: string,
  ): Promise<string | null>;

  /** Reads one working copy, or `null` when it has no stored draft. */
  readDraft(
    accountId: string,
    workspaceId: string,
    workingCopyId: string,
  ): Promise<Draft | null>;

  /**
   * Moves the base of one working copy to the current accepted head.
   *
   * Used when a person keeps a draft that was written over an older head.
   * The text is untouched; only the parent that the next checkpoint names
   * changes, so the following Save reaches the server instead of naming a
   * head the server no longer has. The draft then names the whole stored
   * document as seen, so the choice does not come back. Does nothing when no
   * draft is stored.
   */
  rebaseDraft(
    accountId: string,
    workspaceId: string,
    workingCopyId: string,
  ): Promise<void>;

  /**
   * Removes one working copy draft.
   *
   * Used when a person takes the accepted head instead of a stale draft.
   * A recovery choice supplies its expected draft and recovery identifier.
   * The store keeps that exact version and removes it in one transaction.
   * A changed draft is retained and rejects with `stale` for a fresh choice.
   * Other callers keep the text first, in the recovery area or clipboard.
   * Checkpoints and queue entries are never touched.
   * After the last draft is removed, with no queued version for the file,
   * the local head follows the accepted head for the next open.
   */
  dropDraft(
    accountId: string,
    workspaceId: string,
    workingCopyId: string,
    recovery?: {
      readonly expected: Draft;
      readonly recoveryId: string;
      /** The displayed recovery text, when the document leads the draft. */
      readonly text?: string | undefined;
    },
  ): Promise<void>;

  /**
   * Creates one immutable checkpoint and queues its mutation.
   *
   * Content, the checkpoint, the local head, and the queue entry commit in one
   * transaction, so a queued mutation always has its content. Returns `null`
   * when the checkpoint is suppressed because the content, the path, and the
   * deletion state are unchanged and no message was given.
   *
   * Rejects with a `stale` failure when the stored draft of the same working
   * copy is newer than the supplied one. An older buffer must never become
   * an immutable version, so nothing is written and the caller flushes its
   * newest text first.
   *
   * A new checkpoint always becomes the local head. The server rebases it on
   * the current accepted head when another save reached the server first.
   *
   * `source` states where the text work comes from. An open editor passes
   * `document`: the version then holds the text of the stored document, and
   * the text of the draft becomes no work.
   */
  checkpoint(
    draft: Draft,
    message: string | null,
    source: CheckpointSource,
  ): Promise<QueueEntry | null>;

  /**
   * Gives every named file a new path in one transaction.
   *
   * A move is one operation of this port and not a draft that a caller
   * composes, because the path of a note lives on every working copy of that
   * note. Each file gets one checkpoint that keeps the text the note reads
   * with right now and carries the new path, and every stored draft of that
   * file takes the new path as well, keeping its text, its sequence, and its
   * parent. No working copy of a moved file can hold the old path, so a later
   * save of an open editor cannot write the move back.
   *
   * Either every named file moves or none does. A file that already carries
   * its target path is skipped and produces no checkpoint. The answer holds
   * one queue entry per file that moved, in the order of `moves`.
   *
   * Rejects with a `stale` failure when a named file is unknown on this
   * device or is deleted, because the caller read a list that has moved on.
   */
  moveFiles(
    accountId: string,
    workspaceId: string,
    moves: readonly FileMove[],
  ): Promise<readonly QueueEntry[]>;

  /**
   * Moves every named file to Trash in one transaction.
   *
   * A deletion is one operation of this port for the same reason a move is:
   * the deletion state of a note lives on every working copy of that note.
   * Each file gets one tombstone checkpoint, which carries no text, and every
   * stored draft of that file is marked deleted as well, so no open editor can
   * bring the note back with its next save.
   *
   * Either every named file reaches Trash or none does. A file that is
   * already deleted is skipped and produces no checkpoint. The answer holds
   * one queue entry per file that moved, in the order of `fileIds`.
   *
   * Rejects with a `stale` failure when a named file is unknown on this
   * device, because the caller read a list that has moved on.
   */
  trashFiles(
    accountId: string,
    workspaceId: string,
    fileIds: readonly string[],
  ): Promise<readonly QueueEntry[]>;

  /**
   * Brings one note back from Trash, with or without a connection.
   *
   * The note takes the path of before its deletion, or a free one beside it,
   * and the text of its document. The version names the deletion that it ends
   * in `restoredFrom`. The server brings the note back only when that deletion
   * is still the newest version, so a restore that arrives late never undoes a
   * later deletion, and it cannot bring back a note that is deleted for good.
   * The file, each working copy and the queue change in one transaction.
   *
   * The answer is `null` when the note is not in Trash here, also after an
   * earlier restore that waits. Rejects with a `stale` failure when this device
   * does not hold the text of the note, and only the server can restore it.
   */
  restoreFile(
    accountId: string,
    workspaceId: string,
    fileId: string,
  ): Promise<QueueEntry | null>;

  /**
   * Keeps one note that a screen read from the server.
   *
   * The write is refused for a file this device already holds, so it never
   * touches local work and never moves an accepted head backwards. It advances
   * no cursor: the ordered feed stays the one source of the mirror. It exists
   * so that a note a person can open is a note they can act on.
   */
  cacheServerNote(
    accountId: string,
    workspaceId: string,
    note: ServerNote,
  ): Promise<void>;

  /** The queued mutations of one workspace, in submission order. */
  pending(
    accountId: string,
    workspaceId: string,
  ): Promise<readonly QueueEntry[]>;

  /**
   * The saves of `mutationIds` that the server accepted.
   *
   * A save also leaves the queue without the server, for example when its
   * words go to a recovered note.
   */
  acceptedSaves(
    accountId: string,
    workspaceId: string,
    mutationIds: readonly string[],
  ): Promise<ReadonlySet<string>>;

  /**
   * Every workspace of one account that still holds a queued mutation.
   *
   * A save is durable when it reaches this store and it reaches the server
   * when the sync engine of its workspace sends it. A person who switches to
   * another workspace must not leave a save behind, so the application runs an
   * engine for the open workspace and for every workspace this call names. The
   * answer holds no duplicate and its order is not meaningful.
   */
  queuedWorkspaces(accountId: string): Promise<readonly string[]>;

  /**
   * Freezes the request digest of one queued mutation and marks it sending.
   *
   * The body cannot change after this point, so a retry repeats the same
   * operation.
   */
  markSending(
    accountId: string,
    mutationId: string,
    digest: string,
  ): Promise<void>;

  /**
   * Records that the server failed to process one queued mutation, so a
   * restart of the application keeps the count.
   */
  noteFailedTry(
    accountId: string,
    mutationId: string,
    failed: FailedTries,
  ): Promise<void>;

  /**
   * Marks one queued mutation as conflicting, keeping its body.
   *
   * `errorCode` is optional, so a caller that does not know why the server
   * refused the mutation keeps the stored reason.
   *
   * The parked state and its recovery copies are written in one transaction.
   * In that transaction, each unsent save that names a revision of the
   * parked mutation as its parent takes the parent of that revision, so no
   * later save builds on a revision that the server does not hold, and each
   * earlier parked mutation that this one supersedes leaves with its
   * checkpoints and its kept text.
   */
  markConflict(
    accountId: string,
    mutationId: string,
    details?: {
      readonly errorCode?: string | null;
      readonly recovery?: readonly RecoveryInput[];
    },
  ): Promise<void>;

  /**
   * Removes one queued mutation and the local work that only it held.
   *
   * Used when the server refused the mutation for good and repeating it can
   * never help, for example a deletion that the server refused because the
   * note changed on another device. The queue entry, the checkpoints of the
   * mutation, and the local head that they set are removed in one
   * transaction, so the file goes back to its accepted state. A deletion flag
   * that the discarded mutation set is cleared as well, because the accepted
   * head that the server kept is not a tombstone. Each checkpoint, unsent
   * save and draft that names a removed checkpoint moves to its first kept
   * ancestor, so the next save names a revision that the server holds.
   *
   * With `drop`, a draft that has the path of the mutation goes back to the
   * accepted path too, for a person who gives the change up. The document of
   * the note keeps its words, and the next open sends each word that no other
   * save holds. By default the draft keeps the path, for a caller that sends
   * the change again.
   *
   * Discarding an unknown mutation does nothing.
   */
  discardQueueEntry(
    accountId: string,
    mutationId: string,
    name?: 'keep' | 'drop',
  ): Promise<void>;

  /**
   * Takes one parked save out of the queue for a Retry, and answers its work.
   *
   * The document holds the work of the save when it observed every insertion
   * and deletion of each revision of the save for the note. A document of
   * another generation answers `text`.
   *
   * The kept text leaves in the same transaction, because the note holds the
   * work. The document of a `document` save gets the mark of words that no
   * version holds. For `text`, the kept text is the only copy, so it stays
   * until the caller has written it. For `gone` and `trashed`, nothing changes.
   * For `restore`, the note is in Trash again, and its document holds its words.
   */
  takeParked(
    accountId: string,
    workspaceId: string,
    save: ParkedSaveKey,
  ): Promise<ParkedWork>;

  /**
   * Moves the preconditions of one queued mutation to the current heads.
   *
   * Used after the server refused a mutation with a failed precondition and
   * the client has read the accepted state again. Only a mutation that still
   * waits may move, so a frozen body is never rewritten: the answer is `null`
   * when the mutation is unknown or already sent. The frozen digest is
   * cleared with the change, because the body that the next send covers is
   * not the body that the digest names.
   */
  reparentQueueEntry(
    accountId: string,
    mutationId: string,
    expectedHeads: Readonly<Record<string, string | null>>,
  ): Promise<QueueEntry | null>;

  /**
   * Gives a note that the server holds at no path another one, in place: a
   * note that the server never took, or one that comes back from Trash.
   *
   * Each save of the note that waits takes the path, with its version, the
   * file and each working copy that had a path of those saves. No version is
   * written, so words that no version holds stay unsaved work. The saves lose
   * their frozen digests. The caller knows that the server refused them.
   *
   * Answers `false` and changes nothing when the server holds the note live or
   * no such save of it waits.
   */
  renameUnsentNote(
    accountId: string,
    workspaceId: string,
    fileId: string,
    toPath: string,
  ): Promise<boolean>;

  /**
   * Applies one server answer to every mutation that it accepted.
   *
   * `results` holds one result for each mutation of the sent request, in queue
   * order. All of them apply in one transaction, so a tab that closes keeps
   * the whole request in the queue or none of it. A request that left the
   * queue in part would send saved revisions again under another identity.
   *
   * Each result removes exactly its mutation's queue entry, marks its
   * checkpoints accepted, moves the accepted heads to the acknowledged
   * revisions, advances the mutable precondition of each unsent save that
   * follows it, and stores the receipt. Drafts and checkpoints created after the
   * submission are preserved. Acknowledging the same mutation twice does
   * nothing. A file that the feed already moved past the acknowledged revision
   * keeps the head of the feed.
   *
   * A note whose accepted revision is merged gets a Review that names the
   * newest checkpoint of this mutation for that note. The answers of one
   * commit share its cursor, so the mutations of one sent batch make one
   * Review for a note and its base is the last checkpoint of the batch.
   *
   * Each parked mutation that the accepted one supersedes leaves in the same
   * transaction, with its checkpoints and its kept text.
   */
  acknowledge(
    accountId: string,
    results: readonly AcceptedChangeset[],
  ): Promise<void>;

  /** The moved saves of release 0.4 in one workspace, in their order. */
  legacySaves(
    accountId: string,
    workspaceId: string,
  ): Promise<readonly LegacySave[]>;

  /**
   * Applies the receipt of one moved save that release 0.4 sent.
   *
   * An accepted save marks its checkpoints accepted and leaves the moved
   * saves. An absent save becomes unsent. A save whose identity names another
   * request goes to the recovery area with its text. Settling an unknown save
   * does nothing.
   */
  settleLegacySave(
    accountId: string,
    mutationId: string,
    receipt: LegacyReceipt,
  ): Promise<void>;

  /**
   * Places the work of release 0.4 on the documents of its notes.
   *
   * Each moved save whose notes have their documents becomes a queued save
   * under its own identity, and each moved draft takes the joined text. Work
   * that cannot be placed goes to the recovery area. `waiting` counts the
   * moved saves and drafts that still wait, for a document or a receipt.
   * Nothing in the workspace may be sent while it is above zero, because a
   * later save can depend on an earlier one.
   */
  placeLegacyWork(
    accountId: string,
    workspaceId: string,
  ): Promise<{ readonly waiting: number }>;

  /** The local checkpoints of one file, oldest first. */
  listCheckpoints(
    accountId: string,
    workspaceId: string,
    fileId: string,
  ): Promise<readonly CheckpointRecord[]>;

  /**
   * The recovery area of one account and workspace.
   *
   * Recovery records stay bound to the account that wrote them. A caller
   * shows them only after that same account signs in again.
   */
  recover(
    accountId: string,
    workspaceId: string,
  ): Promise<readonly RecoveryRecord[]>;

  /**
   * Keeps one pending text in the account-bound recovery area.
   *
   * Used when a purge or a sign-out leaves local work that the server can no
   * longer accept. The record stays under the original account for clipboard
   * copying or explicit removal.
   */
  addRecovery(
    accountId: string,
    workspaceId: string,
    entry: RecoveryInput,
  ): Promise<RecoveryRecord>;

  /**
   * Removes one recovery record of the calling account.
   *
   * A Review that names the record goes with it in the same transaction, so
   * no note offers a comparison with text that is gone.
   */
  removeRecovery(
    accountId: string,
    workspaceId: string,
    recoveryId: string,
  ): Promise<void>;

  /**
   * The Reviews that wait for one note on this device, oldest first.
   *
   * `acknowledge` writes a merge event in the transaction that applies the
   * answer, and the placement of earlier work writes a recovery event in the
   * transaction that keeps the text, so an event exists exactly when its
   * cause does.
   */
  listReviews(
    accountId: string,
    workspaceId: string,
    fileId: string,
  ): Promise<readonly ReviewRecord[]>;

  /**
   * Clears one Review on this device. Every other Review stays.
   *
   * The work that the event names is not touched: a checkpoint stays in local
   * history and kept text stays in the recovery area. Clearing an unknown
   * Review does nothing.
   */
  clearReview(
    accountId: string,
    workspaceId: string,
    reviewId: string,
  ): Promise<void>;

  /** The accepted file metadata of one workspace, ordered by path. */
  listAcceptedFiles(
    accountId: string,
    workspaceId: string,
  ): Promise<readonly LocalAcceptedFile[]>;

  /** Files known from accepted metadata or durable drafts. */
  listLocalFiles(
    accountId: string,
    workspaceId: string,
  ): Promise<readonly LocalFileSummary[]>;

  /**
   * Every path of one workspace that the server holds or may hold.
   *
   * The answer names, for each file, the path of `listLocalFiles` unless the
   * note is in Trash, the accepted path, the path of each live queued save
   * in any state, and the path of each kept text. A free name avoids all of
   * them, so a note never takes a name that an unsent or a parked save left
   * on the server.
   */
  listHeldPaths(
    accountId: string,
    workspaceId: string,
  ): Promise<readonly HeldPath[]>;

  /**
   * What the note list of one workspace needs, from one read: the answers of
   * `listLocalFiles` and `listHeldPaths`, and whether this device holds a sync
   * cursor of the present protocol, so the files are all files of its last
   * sync. With `fileIds`, the files and the paths are those of these files only.
   */
  readWorkspaceFiles(
    accountId: string,
    workspaceId: string,
    fileIds?: readonly string[],
  ): Promise<LocalWorkspaceFiles>;

  /**
   * Replaces the dates that this device keeps from the list of the server. It
   * keeps nothing for a workspace with no sync cursor, such as after a
   * sign-out.
   */
  keepListedDates(
    accountId: string,
    workspaceId: string,
    dates: readonly ListedDates[],
  ): Promise<void>;

  /** The kept dates, or `null` when this device holds none. */
  readListedDates(
    accountId: string,
    workspaceId: string,
  ): Promise<readonly ListedDates[] | null>;

  /** Save state derived only from records of one file. */
  readFileSaveSnapshot(
    accountId: string,
    workspaceId: string,
    fileId: string,
  ): Promise<FileSaveSnapshot>;

  /** Refused queue records of one workspace, for the Needs attention list. */
  listLocalConflicts(
    accountId: string,
    workspaceId: string,
  ): Promise<readonly LocalConflict[]>;

  /**
   * Reads one cached note, with the newest saved draft applied.
   *
   * The draft is compared with the accepted head before it is returned. A
   * draft that matches the accepted head is removed and the head is
   * returned, so one keystroke cannot shadow newer server text for good. A
   * draft over an older head whose text differs is returned with `stale`
   * set and with the accepted head text beside it.
   */
  readCachedNote(
    accountId: string,
    workspaceId: string,
    fileId: string,
  ): Promise<LocalCachedNote | null>;

  /**
   * The notes with words that no version holds, as after a crash, or those of
   * `fileIds` alone.
   */
  waitingWords(
    accountId: string,
    workspaceId: string,
    fileIds?: readonly string[],
  ): Promise<readonly WaitingWords[]>;

  /**
   * The notes with text on this device that it does not list: deleted for good,
   * or in Trash and left out of a full snapshot.
   */
  unlistedNotes(
    accountId: string,
    workspaceId: string,
  ): Promise<readonly string[]>;

  /**
   * The live document of one note, as this device holds it.
   *
   * The open editor binds to this document, so the text a person edits and
   * the text of the note are one value. A note this device has not received
   * yet answers `null`.
   */
  readNoteDocument(
    accountId: string,
    workspaceId: string,
    fileId: string,
  ): Promise<NoteDocument | null>;

  /**
   * Appends work of the open editor to the pending updates of a note.
   *
   * One small write with no decode of the document, so the editor writes the
   * work of each frame at once and a closed tab loses no key. Every read of the
   * document returns it with its updates, and the store folds them in when
   * their count passes a bound, at a checkpoint and on a write of the document.
   * The write announces a `document` change marked with `writer`, the working
   * copy that wrote it. Work for a note whose document this device lacks is
   * refused as `stale`, so a key in one tab brings back no note after a
   * sign-out in another. `epoch` is the generation of the document that the
   * work builds on, and work for a stored document of another generation is
   * refused as `stale` too, so it never names items that the stored document
   * lacks. A note that this device starts is generation 1.
   */
  appendNoteWork(
    accountId: string,
    workspaceId: string,
    fileId: string,
    epoch: number,
    update: Uint8Array,
    writer: string,
  ): Promise<void>;

  /**
   * Appends work of the open editor while its page ends.
   *
   * A page that ends gets no answer from its database, so a write that reads
   * first never commits. This one asks for the write and its commit before it
   * returns, and the browser then completes it without the page. The caller
   * must know that this device holds the document of the note. When that is no
   * longer so, the store removes the work after the write: at once and with a
   * `stale` refusal while the page runs, else at the next open. The work may
   * repeat work of an append that did not settle.
   *
   * The browser drops the write when a transaction of this page still blocks
   * it. With `pageEnds` the store therefore aborts its transactions first. They
   * could not commit without the page. When the person stays, each of them fails
   * as `aborted`, and its owner tries again.
   *
   * The browser can drop the write all the same, so the store also copies the
   * work outside of the database until the write arrives. An open editor whose
   * `updates` always hold all of its work that no write confirmed gives itself
   * as `editor`. The store then keeps only its newest copy.
   */
  keepNoteWork(
    accountId: string,
    workspaceId: string,
    fileId: string,
    epoch: number,
    updates: readonly Uint8Array[],
    writer: string,
    pageEnds: boolean,
    editor?: object,
  ): Promise<void>;

  /**
   * Copies a new name outside of the database while its page ends, before the
   * call returns. The next open gives it to the note, unless the note got
   * another name in the meantime. Answers what to call when the database holds
   * the name.
   */
  keepNoteName(name: UnconfirmedName): () => void;

  /**
   * Merges a whole piece of work into the stored document of a note.
   *
   * Every write reads the stored row again inside the same transaction and
   * merges into it, so two tabs that write before either reads the other
   * cannot lose work. The answer is the document after the merge. The open of a
   * note writes its start work here, and an editor whose append failed writes
   * its whole document here before a checkpoint. Work of another generation
   * than the stored document is refused as `stale`, as `appendNoteWork` refuses
   * it. `isOwn` states that the person typed the work, so it waits as an
   * append does until a version holds it. `wasStored` states that this device
   * held the document, so a missing one left the device, for example at a
   * sign-out in another tab, and the work is refused as `stale`.
   */
  mergeNoteWork(
    accountId: string,
    workspaceId: string,
    fileId: string,
    epoch: number,
    update: Uint8Array,
    isOwn?: boolean,
    wasStored?: boolean,
  ): Promise<NoteDocument>;

  /**
   * Local note bodies with current drafts applied, or the leading drafts
   * alone. `fileIds` limits the read to those notes; a note of the list that
   * is not searchable, such as a deleted one, is not in the answer.
   *
   * A read of every body goes in parts, so a write can come between two of
   * them. `signal` stops that read.
   */
  listSearchFiles(
    accountId: string,
    workspaceId: string,
    draftsOnly?: boolean,
    fileIds?: readonly string[],
    signal?: AbortSignal,
  ): Promise<readonly LocalSearchFile[]>;

  /** Whether the content body of one digest is stored locally. */
  hasContent(
    accountId: string,
    workspaceId: string,
    digest: string,
  ): Promise<boolean>;

  /**
   * Deletes the private local data of one account.
   *
   * With a workspace ID only that partition is cleared, otherwise every
   * workspace of the account. Drafts, checkpoints, contents, accepted
   * metadata, queue entries, receipts, staged snapshots, cursors, recovery
   * records, and workspace preferences are removed. The device identity
   * survives.
   */
  clearPrivateData(accountId: string, workspaceId?: string): Promise<void>;

  /** Reads pending text before a workspace becomes inaccessible or read only. */
  workspaceAccessCopies(
    accountId: string,
    workspaceId: string,
  ): Promise<readonly AccessRecoveryCopy[]>;
  /** Clears source work only if it still matches the durable copies. */
  clearWorkspaceAccess(
    accountId: string,
    workspaceId: string,
    expected: readonly AccessRecoveryCopy[],
    removed: boolean,
  ): Promise<boolean>;

  /**
   * Deletes the private data of every other account of this origin that
   * holds no work, when one account signs in. After a sign-out no account is
   * signed in, and `null` names that: the private data of every account of the
   * origin that holds no work goes.
   *
   * A partition holds work when it has a queued save in any state, a
   * recovery record, a save or a draft of release 0.4 that waits for
   * placement, or a draft whose text no checkpoint holds. Such a partition
   * stays, out of view, until its own account signs in or signs out. Every
   * other partition of another account goes, as `clearPrivateData` removes
   * one, and so do the account-wide settings of an account that keeps no
   * partition. The device identity survives.
   *
   * The check and the deletion are one transaction, so no write of another
   * tab lands between them. Answers the accounts that keep a partition.
   *
   * `stillSignedIn` runs in that transaction before the first deletion. When
   * it answers `false`, another tab changed the account and nothing goes.
   */
  clearIdleAccounts(
    signedInAccountId: string | null,
    stillSignedIn?: () => boolean,
  ): Promise<readonly string[]>;

  /** The current sync worker lease, or `null` when none is stored. */
  readLeaseState(): Promise<LeaseState | null>;

  /**
   * Takes the single sync worker lease of this store.
   *
   * Returns `true` and records `ownerId` with `expiresAt` (milliseconds since
   * the Unix epoch) when no lease exists, when the stored one already expired,
   * or when this owner already holds it. Returns `false` when another owner
   * holds a live lease. A worker whose lease expired without renewal has
   * failed, so another worker may take over.
   *
   * `provable` goes into the row (see `LeaseState`). `from` names a live lease
   * of an owner that is gone. This worker takes it only while the row still
   * holds that owner and that end time, so of two workers only one gets it, and
   * an owner that came back keeps it.
   */
  acquireLease(
    ownerId: string,
    expiresAt: number,
    options?: {
      readonly provable?: boolean;
      readonly from?: LeaseState | undefined;
    },
  ): Promise<boolean>;

  /**
   * Gives up the sync worker lease.
   *
   * Removes the lease only when `ownerId` holds it. Releasing a lease that
   * another worker took over does nothing.
   */
  releaseLease(ownerId: string): Promise<void>;

  /**
   * Records the plan of one downloaded snapshot before its content arrives.
   *
   * `revisionIds` names every immutable revision the snapshot captured, and
   * `cursor` is the captured high-water position. Staging never touches
   * drafts, checkpoints, the queue, or accepted metadata.
   *
   * The plan sketch names only the token, the revisions, and the cursor. The
   * account and the workspace travel explicitly because every port method is
   * partition bound: the token alone cannot place the staged row.
   *
   * An earlier plan of the same `owner` that never activated gives this plan
   * the revisions that it already stored, because a revision is immutable,
   * and goes. A plan of another owner, such as another tab that still fills
   * it, stays. The answer names the revisions that still need a read.
   *
   * `baseCursor` is the stored cursor that the caller read before it asked the
   * server for the snapshot. The plan rejects with an `aborted` failure, here
   * and at its activation, when another engine moved the stored cursor past
   * the plan since then. A cursor that did not move can be later than the
   * plan, because a server can come back from a backup.
   *
   * `served` names the files of the plan that may keep the rows of the device.
   * A file whose rows already are what the download would write needs no read.
   * Without `served` the answer names every revision that is not staged.
   */
  stageSnapshot(
    accountId: string,
    workspaceId: string,
    token: string,
    revisionIds: readonly string[],
    cursor: string,
    baseCursor: string | null,
    owner: string,
    taskItems?: readonly FrozenTaskItem[],
    syncVersion?: number,
    served?: readonly SnapshotFile[],
  ): Promise<readonly string[]>;

  /**
   * Stores one downloaded snapshot revision in the staging area.
   *
   * Markdown text is stored by its digest; attachment revisions keep their
   * metadata so their bytes can be fetched on use. Nothing becomes accepted
   * metadata until `activateSnapshot` runs.
   */
  storeSnapshotRevision(
    accountId: string,
    workspaceId: string,
    revision: SnapshotRevision,
  ): Promise<void>;

  /** Stores a batch of downloaded revisions in one transaction. */
  storeSnapshotRevisions(
    accountId: string,
    workspaceId: string,
    revisions: readonly SnapshotRevision[],
  ): Promise<void>;

  /**
   * Makes a fully downloaded snapshot the accepted state.
   *
   * Rejects with an `aborted` failure when any staged revision or its
   * required content is still missing, or when the rows of a file that
   * the staging left out changed, or when another engine moved the stored
   * cursor past the plan; the caller then restarts the download and keeps its
   * local work. A held file keeps its rows, because they already are what the
   * download would write. Otherwise advances accepted heads and the cursor in
   * one transaction. Files with unsubmitted local work keep their local head,
   * their drafts, and their queued mutations: a remote head never replaces a
   * dirty working copy. A draft that differs from the snapshot head counts as
   * local work.
   *
   * Accepted work of this device that the server lost becomes work with no
   * version again, so it goes back to the server. The answer is the number of
   * notes with such work.
   */
  activateSnapshot(
    token: string,
    taskAnswers?: readonly import('./task-queue.ts').TaskQueueEntry[],
    facts?: SnapshotFacts,
  ): Promise<number>;

  /**
   * The accepted versions of the notes of this device that a snapshot does not
   * name. The server lost the ones that it does not know. `served` names the
   * files of the snapshot.
   */
  versionsToCheck(
    accountId: string,
    workspaceId: string,
    served: readonly SnapshotFile[],
  ): Promise<readonly FileVersion[]>;

  /**
   * The versions that the server accepted after this device last held every
   * change. The feed did not bring them yet, so the mark of the cursor says
   * nothing about them.
   */
  savesToCheck(
    accountId: string,
    workspaceId: string,
  ): Promise<readonly FileVersion[]>;

  /**
   * Puts a save that the server refused, and each other save of its notes, on
   * the versions that the server has now. The answer is `false` when the save
   * names no version that the server can lack.
   */
  followServedHead(
    accountId: string,
    workspaceId: string,
    mutationId: string,
  ): Promise<boolean>;

  /** The mark of the stored cursor, or `null`. */
  readCursorMark(
    accountId: string,
    workspaceId: string,
  ): Promise<string | null>;

  /** The commit ordered position this device consumed, or `null`. */
  readCursor(
    accountId: string,
    workspaceId: string,
    syncVersion?: number,
  ): Promise<string | null>;

  /**
   * When this device last read the feed of the workspace to its end, or
   * `null` when it never did.
   */
  readCurrentAt(accountId: string, workspaceId: string): Promise<string | null>;

  /**
   * Applies ordered remote changes and advances the cursor.
   *
   * Every file change updates the accepted head and stores its content;
   * files with unsubmitted local work keep their local head and drafts. A
   * file counts as having local work when its local head is ahead of its
   * accepted head, and also when a draft of it differs from the incoming
   * head.
   * Records without a file only advance the cursor. The whole batch and the
   * cursor commit in one transaction.
   *
   * `fromCursor` is the stored cursor that the changes follow. When the store
   * holds another one, or none of this protocol version, another engine moved
   * on: nothing is written and the answer is `false`. The caller then reads
   * on from the stored cursor.
   */
  applyRemoteChanges(
    accountId: string,
    workspaceId: string,
    changes: readonly RemoteChange[],
    nextCursor: string,
    fromCursor: string | null,
    syncVersion?: number,
    taskAnswers?: readonly import('./task-queue.ts').TaskQueueEntry[],
    /**
     * When the read of this page started. An empty page proves the device
     * current as of that time, not as of its arrival.
     */
    readStartedAt?: string,
    /** The mark of `nextCursor`, when the server gave one. */
    mark?: string,
    /** Keeps the state of `taskAnswers` that the feed did not bring. */
    keepsLostTasks?: boolean,
  ): Promise<boolean>;

  /**
   * Forgets files that the server deleted for good.
   *
   * Such a file leaves no row on the server, so any local record of it would
   * keep the note in the tree or send it again. Words that only this device
   * holds go to the recovery area with the reason `purged`, one text for each
   * file, unless `setDeletedHere` names the file.
   */
  forgetPurgedFiles(
    accountId: string,
    workspaceId: string,
    fileIds: readonly string[],
  ): Promise<void>;

  /**
   * Keeps the words of notes for which the server refused a save, because they
   * are in Trash. The saves leave the queue, and their words stay in the
   * document until a restore. The notes are then in Trash here too, also when a
   * restore of this device waited. A save of a new name alone still goes to the
   * server.
   *
   * Answers `false` when the newest head that this device read of a note is
   * live. With `unknownDeletion`, such a note leaves the list, because this
   * device read a state of the server that does not name the deletion. A note
   * also leaves the list when the server refused the restore of the newest
   * deletion that this device knows, because each later restore would name it.
   */
  keepInTrash(
    accountId: string,
    workspaceId: string,
    fileIds: readonly string[],
    unknownDeletion: boolean,
  ): Promise<boolean>;

  /**
   * Removes a note that the server never held and in which no person wrote.
   * `madeText` is the text that the app wrote in it, `null` for none.
   *
   * Answers `false` and changes nothing when the note or a version of it holds
   * another text, when it has another path, when a to-do that waits names it, or
   * when a save of it holds another file too.
   */
  dropUnsentNote(
    accountId: string,
    workspaceId: string,
    note: {
      readonly fileId: string;
      readonly path: string;
      readonly madeText: string | null;
    },
  ): Promise<boolean>;

  /**
   * Notes that the person deletes these files for good on this device, or that
   * the server refused it. The words of such a file are not kept. The note
   * comes before the request, because the feed can bring the deletion before
   * the answer, and another tab can read that feed.
   *
   * Answers the files that took the note. A file that is live on this device,
   * for example after a restore that waits, or that has a save that waits,
   * takes no choice, and the caller must not delete it. A device that is full
   * notes nothing and still answers. Without an answer the device could not read
   * its notes, and the caller must delete none of them.
   */
  setDeletedHere(
    accountId: string,
    workspaceId: string,
    fileIds: readonly string[],
    isDeleted: boolean,
  ): Promise<readonly string[]>;

  /** Closes the database connection. A schema upgrade needs every tab to. */
  close(): Promise<void>;
};
