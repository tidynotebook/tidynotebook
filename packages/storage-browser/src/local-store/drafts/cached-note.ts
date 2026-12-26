import { Dexie } from 'dexie';
import { contentDigest } from '@tidynotebook/core';
import {
  documentStateVector,
  encodeDocumentDelta,
  readDocumentText,
  readSeenText,
  stateVectorCovers,
  stateVectorHasInserts,
} from '@tidynotebook/note-document';
import type { LocalCachedNote, NoteDocument } from '@tidynotebook/sync';
import { guard, type DraftRow, type FileRow } from '../../database.ts';
import { validateAcceptedFile, validateDraft } from '../../migrations.ts';
import {
  foldDocumentRow,
  holdsUnversionedWork,
  pendingDocumentUpdates,
  readStoredDocumentRow,
} from '../documents.ts';
import { withDraftWork } from '../draft-work.ts';
import {
  bodyOfDigest,
  canHoldLostWords,
  draftBase,
  draftLeads,
  draftsOfFile,
  localVersion,
  pathOnBase,
  placedPath,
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
  if (file === null || file.kind !== 'note') return null;
  const acceptedPath = file.path;
  const acceptedRevisionId = file.acceptedHeadRevisionId;
  const note = {
    fileId,
    path: file.path,
    text: '',
    deleted: file.deleted,
    sequence: 0,
    baseRevisionId: file.localHeadRevisionId,
    stale: false,
    acceptedText: null,
    acceptedPath,
    acceptedRevisionId,
  };
  if (file.deleted) return note;
  return localVersion(ctx, file).then((checkpoint) => {
    if (checkpoint?.deleted === true)
      return {
        ...note,
        path: checkpoint.path,
        deleted: true,
        baseRevisionId: checkpoint.revisionId,
      };
    const digest = checkpoint?.digest ?? file.acceptedHeadDigest;
    if (digest === null) return null;
    return bodyOfDigest(ctx, accountId, workspaceId, digest).then((body) =>
      body === null
        ? null
        : {
            ...note,
            path: checkpoint?.path ?? file.acceptedPath ?? file.path,
            text: body,
            baseRevisionId: checkpoint?.revisionId ?? acceptedRevisionId,
          },
    );
  });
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
      async () =>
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
          const file =
            storedFile === undefined ? null : validateAcceptedFile(storedFile);
          // Words of an earlier deletion wait for Needs attention, and they
          // are no version of a note that is live again.
          const draft =
            drafts.find(
              (one) => file?.deleted !== false || !canHoldLostWords(one),
            ) ?? null;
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
            placedPath(ctx, file),
          ]).then(([text, acceptedCheckpoint, head, placed]) => ({
            draft,
            drafts,
            file,
            head,
            placed,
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
  {
    accepted,
    file,
    head,
    placed,
  }: Awaited<ReturnType<typeof readNoteSnapshot>>,
  draft: DraftRow,
): Promise<boolean> {
  const base = draftBase(draft);
  const onBase = (path: string): string => pathOnBase(file, path, base, placed);
  // A draft of an earlier head names the path that the file had there.
  const path =
    base === accepted.revisionId
      ? (head?.path ?? accepted.path)
      : accepted.path && onBase(accepted.path);
  if (accepted.digest === null || draft.deleted || onBase(draft.path) !== path)
    return false;
  if (accepted.text !== null) return accepted.text === draft.text;
  return (
    (await guard('reading a cached note', () => contentDigest(draft.text))) ===
    accepted.digest
  );
}

/**
 * Whether a draft is the first one of a note that this device made, as an
 * earlier release wrote it with no vector. Its version started the document,
 * so each document of that first generation holds the draft.
 */
function startedDocument(draft: DraftRow, document: NoteDocument): boolean {
  return (
    draft.sequence === 1 &&
    draft.baseRevisionId === null &&
    draft.lastCheckpointId !== null &&
    document.epoch === 1
  );
}

/** A stored state vector, or `null` for one that is damaged. */
function readableVector(vector: Uint8Array): Uint8Array | null {
  try {
    stateVectorHasInserts(vector);
    return vector;
  } catch {
    return null;
  }
}

/** Whether `next` is `text` with one more piece at one place. */
function onlyAdds(text: string, next: string): boolean {
  let start = 0;
  while (start < text.length && text[start] === next[start]) start += 1;
  return next.endsWith(text.slice(start)) && next.length >= text.length;
}

/** How a draft with other text stands against a document that lacks its work. */
function apartFrom(
  draft: DraftRow,
  vector: Uint8Array | null,
  document: NoteDocument,
): Pick<ReturnType<typeof standingOf>, 'unseen' | 'ahead'> {
  const text = readDocumentText(document.bytes);
  const seen = draft.seenVector ? readableVector(draft.seenVector) : null;
  // An earlier release stated nothing about a draft whose words the browser
  // refused. It is apart only when it lacks text of the document.
  const isApart =
    text !== draft.text &&
    (seen !== null || (vector === null && !onlyAdds(text, draft.text)));
  const ahead =
    isApart &&
    seen !== null &&
    stateVectorCovers(seen, documentStateVector(document.bytes));
  return { unseen: isApart && !ahead, ahead };
}

/** How a draft stands against the document and the accepted head. */
function standingOf(
  draft: DraftRow,
  accepted: AcceptedHead,
  document: NoteDocument | null,
  /** Whether the document has the work of the draft. */
  isJoined: boolean,
): {
  /** The document, when it already holds the draft. */
  readonly covered: NoteDocument | null;
  readonly merged: boolean;
  /** Whether the draft would remove insertions that its editor never had. */
  readonly unseen: boolean;
  /** Whether the draft builds on all of the document and has other text. */
  readonly ahead: boolean;
  /** Whether the note offers a choice between the draft and the head. */
  readonly stale: boolean;
} {
  // The document can already hold this draft and a newer server head.
  // Offer a choice only when the recovery text is outside the document.
  const seen = draft.seenVector ? readableVector(draft.seenVector) : null;
  const vector =
    draft.documentVector ??
    // A state vector names no removal. A draft with no work is in the document
    // only when the document also shows its text.
    (seen !== null &&
    document !== null &&
    ((isJoined && draft.work) ||
      readSeenText(document.bytes, seen) === draft.text)
      ? seen
      : null);
  const covered =
    document !== null &&
    (vector === null
      ? startedDocument(draft, document)
      : stateVectorCovers(documentStateVector(document.bytes), vector))
      ? document
      : null;
  const live = !draft.deleted && !accepted.deleted;
  const merged =
    covered !== null &&
    vector !== null &&
    stateVectorHasInserts(vector) &&
    live;
  const base = draftBase(draft);
  const { unseen, ahead } =
    live && covered === null && document !== null
      ? apartFrom(draft, vector, document)
      : { unseen: false, ahead: false };
  const stale =
    unseen ||
    (!merged &&
      live &&
      !accepted.isLocal &&
      base !== null &&
      accepted.revisionId !== null &&
      accepted.text !== null &&
      base !== accepted.revisionId);
  return { covered, merged, unseen, ahead, stale };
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
  const stored: NoteDocument | null =
    row === null ? null : { bytes: row.bytes, epoch: row.epoch };
  const { draft, accepted } = snapshot;
  // The words that the browser refused join as the same characters. They join
  // only when the text of the leading draft is then in the document.
  const joined =
    stored === null || draft === null
      ? null
      : await guard('reading a cached note', async () =>
          withDraftWork(stored, snapshot.drafts),
        );
  const isJoined =
    joined !== null &&
    draft !== null &&
    standingOf(draft, accepted, joined, true).covered !== null;
  const document = isJoined ? joined : stored;
  const withDocument = (note: CachedText | null): LocalCachedNote | null =>
    note === null
      ? null
      : {
          ...note,
          document:
            isJoined && stored !== null && joined !== stored
              ? {
                  ...stored,
                  work: encodeDocumentDelta(
                    joined.bytes,
                    documentStateVector(stored.bytes),
                  ),
                }
              : stored,
          unversioned:
            !note.deleted &&
            holdsUnversionedWork(snapshot.row, snapshot.updates),
        };
  // The editor appends each key to the document at once, and a draft
  // follows only after a pause. A note that no draft leads therefore
  // reads as the text of its document, which can hold keys that no draft
  // and no version holds yet. The text of the head would undo them as
  // new work of the open.
  const withHead = (note: CachedText | null): LocalCachedNote | null => {
    return note === null || note.deleted || document === null
      ? withDocument(note)
      : withDocument({ ...note, text: readDocumentText(document.bytes) });
  };

  if (draft === null) return withHead(snapshot.head);

  const hasMissingWork = isJoined && joined !== stored;
  if (!hasMissingWork && (await acceptedHolds(snapshot, draft))) {
    await dropStaleDraft(ctx, accountId, workspaceId, draft);
    return withHead(snapshot.head);
  }

  const { covered, merged, unseen, ahead, stale } = standingOf(
    draft,
    accepted,
    document,
    isJoined,
  );

  // The draft no longer describes its file and holds no stale text to
  // choose from, so the accepted row is the newer statement of the path
  // and of the deletion state.
  const leads = draftLeads(snapshot.file, draft);
  if (!leads && !stale && !merged && !ahead) return withHead(snapshot.head);

  return withDocument({
    fileId,
    path:
      leads || stale
        ? pathOnBase(
            snapshot.file,
            draft.path,
            draftBase(draft),
            snapshot.placed,
          )
        : (snapshot.head?.path ?? accepted.path ?? draft.path),
    text: covered === null ? draft.text : readDocumentText(covered.bytes),
    deleted: draft.deleted,
    workingCopyId: draft.workingCopyId,
    sequence: draft.sequence,
    baseRevisionId: draftBase(draft),
    stale,
    ...(stale ? { draftText: draft.text } : {}),
    acceptedText:
      unseen && document !== null
        ? readDocumentText(document.bytes)
        : stale
          ? accepted.text
          : null,
    acceptedPath: accepted.path,
    acceptedRevisionId: accepted.revisionId,
  });
}
