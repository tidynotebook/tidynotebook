import type { Readable } from 'node:stream';
import type {
  Actor,
  ArchiveJobFence,
  AttachmentMediaType,
  AttachmentObjectRecord,
  Result,
} from '@tidynotebook/core';
import type { ObjectStore } from '../object-store/index.ts';
import type { TaskArchive } from '../task-archive.ts';

export type AttachmentStore = {
  /** Answers the name of the workspace to a person who can export it. */
  permitArchiveRead(
    actor: Actor,
    workspaceId: string,
    signal: AbortSignal,
    readFence?: ArchiveJobFence,
  ): Promise<Result<string>>;
  taskArchive(
    actor: Actor,
    workspaceId: string,
    signal?: AbortSignal,
    fence?: ArchiveJobFence,
  ): Promise<TaskArchive>;
  /** Saves metadata for an uploaded temporary attachment object. */
  saveTemporaryAttachment(
    actor: Actor,
    workspaceId: string,
    object: {
      readonly id: string;
      readonly digest: string;
      readonly size: bigint;
      readonly mediaType: AttachmentMediaType;
      readonly width: number;
      readonly height: number;
    },
    fence?: ArchiveJobFence,
  ): Promise<void>;

  /**
   * One page of the live files of a workspace, in path order, after `after`,
   * with the size of the content of each head. An export plans its archive
   * from them before its first byte.
   */
  archivePlan(
    actor: Actor,
    workspaceId: string,
    after: string | null,
    limit: number,
    order?: 'path' | 'id',
    signal?: AbortSignal,
    readFence?: ArchiveJobFence,
  ): Promise<readonly ArchivePlanRow[]>;

  /**
   * The files of a plan whose image the object store does not hold at the
   * planned size, or why the store cannot say it. It asks the object store
   * only, and no transaction is open.
   */
  missingImages(
    workspaceId: string,
    files: readonly ArchivePlanRow[],
    signal: AbortSignal,
  ): Promise<ReadonlySet<string> | UncheckedImages>;

  /** Reads the Markdown of a batch of immutable revisions from an export plan. */
  readArchiveNotes(
    actor: Actor,
    workspaceId: string,
    revisionIds: readonly string[],
    signal?: AbortSignal,
    readFence?: ArchiveJobFence,
  ): Promise<ReadonlyMap<string, string>>;

  /**
   * The bytes of new content that the owner of the workspace can still take,
   * after the headroom that a write of new content must leave.
   */
  workspaceRoom(actor: Actor, workspaceId: string): Promise<bigint>;

  /** Reads metadata of one attachment object in a workspace. */
  getAttachmentObject(
    actor: Actor,
    workspaceId: string,
    objectId: string,
  ): Promise<AttachmentObjectRecord | null>;

  /**
   * Promotes a temporary attachment object to finalized.
   * Moves bytes to immutable storage if needed.
   */
  finalizeAttachmentObject(
    actor: Actor,
    workspaceId: string,
    objectId: string,
    expectedDigest: string,
    archive?: { readonly importId: string; readonly fence: ArchiveJobFence },
  ): Promise<
    | { readonly ok: true; readonly object: AttachmentObjectRecord }
    | {
        readonly ok: false;
        readonly error: 'not_found' | 'invalid_content' | 'already_unavailable';
      }
  >;

  /**
   * Reads the binary content and metadata of an accepted attachment revision.
   *
   * `path` is the stored path of the revision. Its last segment is the name
   * that the person gave the file, which the download names in its
   * `Content-Disposition` header.
   */
  readAttachmentRevision(
    actor: Actor,
    workspaceId: string,
    revisionId: string,
    signal?: AbortSignal,
    readFence?: ArchiveJobFence,
  ): Promise<AttachmentBytes | null>;

  /**
   * Reads one attachment revision for a reader of a published link.
   *
   * A reader has no account, so this call takes no `Actor`. The digest of the
   * token is what it takes instead: the narrow lookup function of the
   * migration answers the link of that digest, the call adopts the owner
   * account of the link for its own read-only transaction, and it reads
   * nothing outside the workspace of that link. A workspace that the link does
   * not belong to answers nothing, so a caller cannot widen the read by naming
   * another one.
   *
   * It proves that the address holds a live token, and no more. The scope of
   * the link and the reference from the note are the rules of
   * `packages/core`, and `apps/server` proves both before it calls this.
   */
  readPublishedAttachmentRevision(
    tokenDigest: string,
    workspaceId: string,
    revisionId: string,
  ): Promise<AttachmentBytes | null>;

  /**
   * Reclaims attachment bytes. This is the only code that deletes them.
   *
   * It takes an abandoned temporary object, an unreferenced finalized object
   * older than 24 hours, an object that a purge marked unavailable, and the
   * attachments of a deleted workspace. Every deletion runs inside the locked
   * transaction that claims the row, so a concurrent finalize cannot lose its
   * bytes. Returns how many objects were reclaimed.
   */
  reclaimAttachments(now: Date): Promise<number>;

  /**
   * Writes the checked bytes of an upload to its staging key, before the
   * upload answers, so a finalize on any server instance finds them.
   */
  stageAttachmentBytes(
    objectId: string,
    body: Readable,
    size: number,
  ): Promise<void>;

  /** The object store that holds the bytes. */
  readonly objects: ObjectStore;
};

/** The bytes of one accepted attachment revision, and what names them. */
export type AttachmentBytes = {
  readonly stream: Readable;
  readonly size: bigint;
  readonly mediaType: AttachmentMediaType;
  readonly digest: string;
  readonly revisionId: string;
  readonly path: string;
};

/**
 * Why a working object store did not say which images it holds: its key may not
 * ask, its list ended too early, or the look reached its time limit.
 */
export type UncheckedImages = 'refused' | 'incomplete_list' | 'time_limit';

/** One live file of a workspace with the size of its head. */
export type ArchivePlanRow = {
  readonly fileId: string;
  readonly path: string;
  readonly kind: 'note' | 'attachment';
  readonly headRevisionId: string;
  readonly size: number;
  readonly updatedAt: Date;
  /** Where the bytes of an image are, or `null` for a note. */
  readonly image: {
    readonly digest: string;
    readonly objectId: string;
  } | null;
};
