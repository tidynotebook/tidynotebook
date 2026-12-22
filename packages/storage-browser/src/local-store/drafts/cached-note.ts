import { Dexie } from 'dexie';
import { contentDigest } from '@tidynotebook/core';
import {
  documentStateVector,
  readDocumentText,
  stateVectorCovers,
  stateVectorHasInserts,
} from '@tidynotebook/note-document';
import type { LocalCachedNote, NoteDocument } from '@tidynotebook/sync';
import { guard, type DraftRow, type FileRow } from '../../database.ts';
import {
  validateAcceptedFile,
  validateCheckpoint,
  validateDraft,
} from '../../migrations.ts';
import {
  foldDocumentRow,
  pendingDocumentUpdates,
  readStoredDocumentRow,
} from '../documents.ts';
import {
  bodyOfDigest,
  draftLeads,
  draftsOfFile,
  type LocalStoreContext,
} from '../shared.ts';

/** One cached note before the document of its read joins it. */
type CachedText = Omit<LocalCachedNote, 'document' | 'unversioned'>;

/**
 * One note as it reads with no draft applied.
 *
 * The local head wins over the accepted head, because an unsent checkpoint
 * is work this device already promised to send. Returns `null` when the
 * body this device would need is not stored, so the caller can fall back
 * to the server instead of showing an empty note.
 */
function headNote(
  ctx: LocalStoreContext,
  accountId: string,
  workspaceId: string,
  fileId: string,
  file: FileRow | null,
): CachedText | null | Promise<CachedText | null> {
  const { serverOrigin, tables } = ctx;
  if (file === null || file.kind !== 'note') return null;
  const acceptedPath = file.path;
  const acceptedRevisionId = file.acceptedHeadRevisionId;
  if (file.deleted)
    return {
      fileId,
      path: file.path,
      text: '',
      deleted: true,
      sequence: 0,
      baseRevisionId: file.localHeadRevisionId,
      stale: false,
      acceptedText: null,
      acceptedPath,
      acceptedRevisionId,
    };
  const localHead = file.localHeadRevisionId;
  if (localHead !== null && localHead !== file.acceptedHeadRevisionId) {
    return tables.checkpoints
      .get([serverOrigin, accountId, workspaceId, localHead])
      .then((storedCheckpoint: unknown) => {
        if (storedCheckpoint === undefined) return null;
        const checkpoint = validateCheckpoint(storedCheckpoint);
        const note = {
          fileId,
          path: checkpoint.path,
          text: '',
          deleted: checkpoint.deleted,
          sequence: 0,
          baseRevisionId: checkpoint.revisionId,
          stale: false,
          acceptedText: null,
          acceptedPath,
          acceptedRevisionId,
        };
        if (checkpoint.deleted) return note;
        return bodyOfDigest(
          ctx,
          accountId,
          workspaceId,
          checkpoint.digest,
        ).then((body) => (body === null ? null : { ...note, text: body }));
      });
  }
  if (file.acceptedHeadRevisionId === null || file.acceptedHeadDigest === null)
    return null;
  const path = file.path;
  return bodyOfDigest(
    ctx,
    accountId,
    workspaceId,
    file.acceptedHeadDigest,
  ).then((body) =>
    body === null
      ? null
      : {
          fileId,
          path,
          text: body,
          deleted: false,
          sequence: 0,
          baseRevisionId: acceptedRevisionId,
          stale: false,
          acceptedText: null,
          acceptedPath,
          acceptedRevisionId,
        },
  );
}

/**
 * Removes one draft that the accepted head already contains.
 *
 * The removal repeats the check inside its own write transaction: a
 * keystroke may have arrived between the read and this write, and that
 * newer text must survive.
 */
async function dropStaleDraft(
  ctx: LocalStoreContext,
  accountId: string,
  workspaceId: string,
  draft: DraftRow,
): Promise<void> {
  const { serverOrigin, db, tables, publish } = ctx;
  const removed = await guard('removing a matched draft', () =>
    db.transaction('rw', tables.drafts, async (): Promise<boolean> => {
      const stored: unknown = await tables.drafts.get([
        serverOrigin,
        accountId,
        workspaceId,
        draft.workingCopyId,
      ]);
      if (stored === undefined) return false;
      const current = validateDraft(stored);
      if (
        current.sequence !== draft.sequence ||
        current.text !== draft.text ||
        current.path !== draft.path ||
        current.deleted !== draft.deleted
      )
        return false;
      await tables.drafts.delete([
        serverOrigin,
        accountId,
        workspaceId,
        draft.workingCopyId,
      ]);
      return true;
    }),
  );
  if (removed)
    publish({
      accountId,
      workspaceId,
      fileId: draft.fileId,
      kind: 'draft',
    });
}

/** What this device holds of one note, in one transaction. */
function readNoteSnapshot(
  ctx: LocalStoreContext,
  accountId: string,
  workspaceId: string,
  fileId: string,
) {
  const { serverOrigin, db, tables } = ctx;
  const key = { serverOrigin, accountId, workspaceId, fileId };
  // Keep the reads on Dexie's promise chain until the transaction commits.
  return guard('reading a cached note', () =>
    db.transaction(
      'r',
      [
        tables.acceptedFiles,
        tables.checkpoints,
        tables.contents,
        tables.documents,
        tables.documentUpdates,
        tables.drafts,
      ],
      () =>
        Dexie.Promise.all([
          draftsOfFile(ctx, accountId, workspaceId, fileId),
          tables.acceptedFiles.get([
            serverOrigin,
            accountId,
            workspaceId,
            fileId,
          ]),
          readStoredDocumentRow(tables, key),
          pendingDocumentUpdates(tables, key),
        ]).then(([drafts, storedFile, row, updates]) => {
          const draft = drafts[0] ?? null;
          const file =
            storedFile === undefined ? null : validateAcceptedFile(storedFile);
          const acceptedRevision = file?.acceptedHeadRevisionId ?? null;
          const digest = file?.acceptedHeadDigest ?? null;
          return Dexie.Promise.all([
            digest === null
              ? null
              : bodyOfDigest(ctx, accountId, workspaceId, digest),
            acceptedRevision === null
              ? undefined
              : tables.checkpoints.get([
                  serverOrigin,
                  accountId,
                  workspaceId,
                  acceptedRevision,
                ]),
            headNote(ctx, accountId, workspaceId, fileId, file),
          ]).then(([text, acceptedCheckpoint, head]) => {
            const submitted =
              acceptedCheckpoint === undefined
                ? null
                : validateCheckpoint(acceptedCheckpoint).digest;
            return Dexie.Promise.resolve(
              submitted === null || submitted === digest
                ? null
                : bodyOfDigest(ctx, accountId, workspaceId, submitted),
            ).then((submittedText) => ({
              draft,
              file,
              head,
              submittedText,
              row,
              updates,
              accepted: {
                revisionId: acceptedRevision,
                digest,
                path: file?.path ?? null,
                deleted: file?.deleted ?? false,
                isLocal: acceptedCheckpoint !== undefined,
                text,
              },
            }));
          });
        }),
    ),
  );
}

type AcceptedHead = Awaited<ReturnType<typeof readNoteSnapshot>>['accepted'];

/**
 * Whether the accepted head already says everything that a draft says.
 *
 * Such a draft is recovery data with nothing left to recover. It is removed,
 * so one keystroke cannot shadow newer server text for the life of the
 * device. A pending rename or deletion is never treated as equal.
 */
async function acceptedHolds(
  accepted: AcceptedHead,
  draft: DraftRow,
): Promise<boolean> {
  if (accepted.digest === null || draft.deleted || draft.path !== accepted.path)
    return false;
  if (accepted.text !== null) return accepted.text === draft.text;
  return (
    (await guard('reading a cached note', () => contentDigest(draft.text))) ===
    accepted.digest
  );
}

function draftBase(draft: DraftRow): string | null {
  return draft.lastCheckpointId ?? draft.baseRevisionId;
}

/** How a draft stands against the document and the accepted head. */
function standingOf(
  draft: DraftRow,
  accepted: AcceptedHead,
  document: NoteDocument | null,
): {
  /** The document, when it already holds the draft. */
  readonly covered: NoteDocument | null;
  readonly merged: boolean;
  /** Whether the note offers a choice between the draft and the head. */
  readonly stale: boolean;
} {
  // The document can already hold this draft and a newer server head.
  // Offer a choice only when the recovery text is outside the document.
  const vector = draft.documentVector ?? null;
  const covered =
    document !== null &&
    vector !== null &&
    stateVectorCovers(documentStateVector(document.bytes), vector)
      ? document
      : null;
  const live = !draft.deleted && !accepted.deleted;
  const merged =
    covered !== null &&
    vector !== null &&
    stateVectorHasInserts(vector) &&
    live;
  const base = draftBase(draft);
  const stale =
    !merged &&
    live &&
    !accepted.isLocal &&
    base !== null &&
    accepted.revisionId !== null &&
    accepted.text !== null &&
    base !== accepted.revisionId;
  return { covered, merged, stale };
}

/** One note as the editor opens it, or `null` when this device lacks a body. */
export async function readCachedNote(
  ctx: LocalStoreContext,
  accountId: string,
  workspaceId: string,
  fileId: string,
): Promise<LocalCachedNote | null> {
  const key = {
    serverOrigin: ctx.serverOrigin,
    accountId,
    workspaceId,
    fileId,
  };
  const snapshot = await readNoteSnapshot(ctx, accountId, workspaceId, fileId);
  // Fold and decode the document after the reads, with the same snapshot.
  const row = await guard('reading a cached note', async () =>
    foldDocumentRow(key, snapshot.row, snapshot.updates),
  );
  const document: NoteDocument | null =
    row === null ? null : { bytes: row.bytes, epoch: row.epoch };
  const withDocument = (note: CachedText): LocalCachedNote => ({
    ...note,
    document,
    unversioned: false,
  });
  // The server can merge a version and answer before the feed brings the
  // merged text, so the text that this device submitted is a version too.
  const withDocumentText = (
    note: CachedText,
    text: string,
    draftText: string | null,
  ): LocalCachedNote => ({
    ...withDocument({ ...note, text }),
    unversioned: ![
      snapshot.head?.text,
      snapshot.submittedText,
      draftText,
    ].includes(text),
  });
  // The editor appends each key to the document at once, and a draft
  // follows only after a pause. A note that no draft leads therefore
  // reads as the text of its document, which can hold keys that no draft
  // and no version holds yet. The text of the head would undo them as
  // new work of the open (record 0175).
  const withHead = (note: CachedText | null): LocalCachedNote | null => {
    if (note === null) return null;
    return note.deleted || document === null
      ? withDocument(note)
      : withDocumentText(note, readDocumentText(document.bytes), null);
  };

  const draft = snapshot.draft;
  if (draft === null) return withHead(snapshot.head);
  const accepted = snapshot.accepted;

  if (await acceptedHolds(accepted, draft)) {
    await dropStaleDraft(ctx, accountId, workspaceId, draft);
    return withHead(snapshot.head);
  }

  const { covered, merged, stale } = standingOf(draft, accepted, document);

  // The draft no longer describes its file and holds no stale text to
  // choose from, so the accepted row is the newer statement of the path
  // and of the deletion state.
  const leads = draftLeads(snapshot.file, draft);
  if (!leads && !stale && !merged) return withHead(snapshot.head);

  const opened: CachedText = {
    fileId,
    path: leads || stale ? draft.path : (accepted.path ?? draft.path),
    text: draft.text,
    deleted: draft.deleted,
    workingCopyId: draft.workingCopyId,
    sequence: draft.sequence,
    baseRevisionId: draftBase(draft),
    stale,
    ...(stale ? { draftText: draft.text } : {}),
    acceptedText: stale ? accepted.text : null,
    acceptedPath: accepted.path,
    acceptedRevisionId: accepted.revisionId,
  };
  // The save snapshot answers for the text of the draft, so only the keys
  // that followed the draft count here.
  return covered === null
    ? withDocument(opened)
    : withDocumentText(opened, readDocumentText(covered.bytes), draft.text);
}
