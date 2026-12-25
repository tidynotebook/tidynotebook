/**
 * How the workspace accepts the text work of a save.
 *
 * Every accepted text of a note comes through here: a save from a device, an
 * import, a restore from History or Trash, and the link rewrites that follow
 * a move. The rule is the same for each of them, so no writer can reach the
 * text of a note by another path.
 *
 * The order of the checks is the rule:
 *
 * 1. The generation must match. Identities of one generation say nothing
 *    about another, so a save of another epoch is refused before anything
 *    else reads its bytes.
 * 2. The complete observed state decides two questions: whether this save
 *    joins work that the device had not seen, which marks the revision as
 *    merged, and whether a deletion would hide such work, which refuses the
 *    deletion.
 * 3. The update applies to a trial document. A refusal leaves the stored
 *    document exactly as it was.
 * 4. A save keeps one state in each task box that it and another editor
 *    wrote into, so two toggles of one box never leave it with two states.
 * 5. The workspace derives the text of the revision from the result, so the
 *    stored text and the document can never disagree.
 */
import { contentDigest } from './digest.ts';
import {
  fail,
  ok,
  type AcceptedChangeset,
  type ChangesetInput,
  type DocumentSave,
  type DocumentWrite,
  type Result,
  type RevisionInput,
  type StoredRevisionInput,
  type SupersededHead,
  type RequestWork,
} from './model.ts';
import {
  type AppliedDocument,
  type DocumentService,
  type HeadState,
  type StoredDocument,
  type WorkspaceTransaction,
  type WorkTally,
} from './ports.ts';
import { startWork } from './request-work.ts';
import type { Actor } from '../identity/actor.ts';
import { guardReadOnlyFolders } from './read-only.ts';
import { doubledTaskBoxes } from './task-boxes.ts';

/** What the acceptance of one changeset produced for its documents. */
export type AcceptedDocuments = {
  readonly revisions: readonly StoredRevisionInput[];
  readonly documents: readonly DocumentWrite[];
};

/** Whether two byte strings hold the same value. */
export function sameBytes(one: Uint8Array, other: Uint8Array): boolean {
  if (one.byteLength !== other.byteLength) return false;
  return one.every((value, index) => value === other[index]);
}

/** Whether the stored document of a note is this same value. */
function holds(
  stored: ReadonlyMap<string, StoredDocument>,
  fileId: string,
  bytes: Uint8Array,
): boolean {
  return stored.get(fileId)?.bytes === bytes;
}

/**
 * Keeps one state in each task box that two editors wrote into.
 *
 * Two devices that toggle one box before either sees the other each write a
 * state, and the document keeps both, so the box is no task box any more.
 * The two can meet here or on a device before it saves, so every save of
 * text work asks. The save that the workspace accepts last sets the box. The
 * document service changes a box only when its states come from more than one
 * editor, so a text that one person wrote stays as they wrote it.
 */
function settleTaskBoxes(
  service: DocumentService,
  before: Uint8Array,
  applied: AppliedDocument,
  tally: WorkTally,
): Result<AppliedDocument> {
  const slots = doubledTaskBoxes(applied.text);
  if (slots.length === 0) return ok(applied);
  return service.keepWrittenCharacter(before, applied.bytes, slots, tally);
}

/** The document of a note after the work of one save. */
function documentAfter(
  service: DocumentService,
  before: Uint8Array,
  work: DocumentSave['work'],
  { deleted }: RevisionInput,
  tally: WorkTally,
): Result<AppliedDocument> {
  if (work.kind === 'text')
    return service.replaceText(before, work.text, tally);
  if (work.kind === 'update') {
    const applied = service.apply(before, work.update, tally);
    if (!applied.ok) return applied;
    return settleTaskBoxes(service, before, applied.value, tally);
  }
  // A save with no text work, which is how a deletion states what the device
  // had seen, leaves the document exactly as it is. A deletion stores no text,
  // so it does not read the document.
  const text = deleted ? ok('') : service.readText(before, tally);
  if (!text.ok) return text;
  return ok({
    bytes: before,
    text: text.value,
    state: service.observe(before),
  });
}

/** The document that a note holds now, or a started one for a new note. */
function currentDocument(
  service: DocumentService,
  stored: StoredDocument | undefined,
  epoch: number,
): StoredDocument {
  return stored ?? { bytes: service.start(''), epoch };
}

/**
 * The state vector that the feed update of each note starts from.
 *
 * It is the vector before the changeset. A device that synced while a note was
 * in Trash holds no document of it, so the update of a note that comes back
 * starts from the empty document.
 */
function updateStarts(
  service: DocumentService,
  heads: ReadonlyMap<string, HeadState>,
  accepted: readonly StoredRevisionInput[],
  vectorsBefore: ReadonlyMap<string, Uint8Array>,
): ReadonlyMap<string, Uint8Array> {
  const starts = new Map(vectorsBefore);
  const tips = new Map(accepted.map((tip) => [tip.fileId, tip]));
  for (const { fileId, deleted } of tips.values())
    if (!deleted && heads.get(fileId)?.deleted === true)
      starts.set(fileId, service.stateVector(service.start('')));
  return starts;
}

/** The restores of a changeset: each revision with the deletion that it ends. */
export type TrashRestores = ReadonlyMap<string, string>;

/**
 * Separates the restores from Trash of one submission.
 *
 * A device that brings a note back from Trash names the deletion in
 * `restoredFrom`, and it is also the parent. The deletion is no version that
 * History can show, so the stored revision does not name it. The answer is
 * read before a rebase, which replaces the parents.
 */
export function separateTrashRestores(revisions: readonly RevisionInput[]): {
  readonly revisions: readonly RevisionInput[];
  readonly restores: TrashRestores;
} {
  const restores = new Map<string, string>();
  const separated = revisions.map((revision) => {
    const { id, content, deleted, parents, restoredFrom } = revision;
    if (
      restoredFrom === null ||
      deleted ||
      content.kind !== 'markdown' ||
      content.document.work.kind === 'text' ||
      !parents.includes(restoredFrom)
    )
      return revision;
    restores.set(id, restoredFrom);
    return { ...revision, restoredFrom: null };
  });
  return { revisions: separated, restores };
}

/** The newest version of a note, and whether the note is in Trash with it. */
type TrashState = { readonly revisionId: string; readonly inTrash: boolean };

/**
 * Whether one revision leaves its note in Trash.
 *
 * The text work of a device brings a note back, because the edit is the later
 * write. A save with no work leaves it there, and so does work that the
 * document already held: a duplicate never brings a note back. A restore
 * brings it back only when the deletion that it names is still the newest
 * version, so a late or repeated restore never undoes a later deletion. A
 * restore from History and an import state what they want, and the workspace
 * writes their text into the document rather than deciding from it.
 */
function staysInTrash(
  { id, deleted }: RevisionInput,
  before: TrashState | undefined,
  isWorkspaceText: boolean,
  newWork: boolean,
  restores: TrashRestores,
): boolean {
  if (deleted || isWorkspaceText || before?.inTrash !== true) return deleted;
  return !newWork && restores.get(id) !== before.revisionId;
}

/**
 * Applies the document work of every revision of one changeset.
 *
 * The revisions of one file apply in submission order, so two saves of one
 * file in one changeset build on each other exactly as the device wrote them.
 */
export async function acceptDocumentWork(
  service: DocumentService,
  stored: ReadonlyMap<string, StoredDocument>,
  heads: ReadonlyMap<string, HeadState>,
  revisions: readonly RevisionInput[],
  restores: TrashRestores = new Map(),
  tally: RequestWork = startWork(service),
): Promise<Result<AcceptedDocuments>> {
  const trash = new Map<string, TrashState>(
    [...heads].map(([fileId, { revisionId, deleted }]) => [
      fileId,
      { revisionId, inTrash: deleted },
    ]),
  );
  const working = new Map<string, StoredDocument>();
  /** The state vector of each note before this changeset touched it. */
  const vectorsBefore = new Map<string, Uint8Array>();
  const merged = new Set<string>();
  const states = new Map<string, Uint8Array>();
  const accepted: StoredRevisionInput[] = [];

  for (const revision of revisions) {
    if (revision.content.kind !== 'markdown') {
      accepted.push({ ...revision, content: revision.content });
      continue;
    }
    const open = await tally.open(revision.fileId);
    if (!open.ok) return open;
    const save = revision.content.document;
    const before =
      working.get(revision.fileId) ??
      currentDocument(service, stored.get(revision.fileId), save.epoch);
    if (before.epoch !== save.epoch)
      return fail('epoch_mismatch', [revision.fileId]);
    const beforeVector = service.stateVector(before.bytes);
    if (!vectorsBefore.has(revision.fileId))
      vectorsBefore.set(revision.fileId, beforeVector);

    // The workspace itself has seen everything it holds, so a text that it
    // writes is never a merge and never hides work.
    const covered =
      save.observed === null
        ? ok(true)
        : service.covers(save.observed, before.bytes);
    if (!covered.ok) return covered;
    // A deletion that hides text the device never saw is refused, in either
    // arrival order. The person reads that text before they can remove it.
    if (revision.deleted && !covered.value)
      return fail('unseen_work', [revision.fileId]);

    // A deletion carries no work at all. Work under a tombstone would add
    // text while the revision claims to remove the note, and the quota rule
    // that keeps a full workspace manageable reserves capacity for operations
    // that add nothing. The document therefore stays exactly as it is.
    const work = revision.deleted ? { kind: 'none' as const } : save.work;
    const result = documentAfter(service, before.bytes, work, revision, tally);
    if (!result.ok) return result;
    const beforeObserved = service.observe(before.bytes);
    const newWork = !sameBytes(result.value.state, beforeObserved);
    const deleted = staysInTrash(
      revision,
      trash.get(revision.fileId),
      work.kind === 'text',
      newWork,
      restores,
    );
    trash.set(revision.fileId, {
      revisionId: revision.id,
      inTrash: deleted,
    });
    const text = deleted ? '' : result.value.text;
    working.set(revision.fileId, {
      bytes: result.value.bytes,
      epoch: save.epoch,
    });
    states.set(revision.fileId, result.value.state);
    if (!covered.value) merged.add(revision.fileId);
    accepted.push({
      ...revision,
      deleted,
      ...(work.kind === 'update' && newWork
        ? {
            contribution: {
              update: work.update,
              beforeVector,
              beforeObserved,
              epoch: save.epoch,
            },
          }
        : {}),
      content: {
        kind: 'markdown',
        digest: await contentDigest(text),
        text,
      },
    });
  }

  const starts = updateStarts(service, heads, accepted, vectorsBefore);
  const documents: DocumentWrite[] = [];
  for (const [fileId, document] of working) {
    const state = states.get(fileId);
    if (state === undefined) continue;
    const vectorBefore = starts.get(fileId) ?? new Uint8Array();
    documents.push({
      fileId,
      bytes: document.bytes,
      changed: !holds(stored, fileId, document.bytes),
      epoch: document.epoch,
      state,
      merged: merged.has(fileId),
      update: service.delta(document.bytes, vectorBefore),
      vectorBefore,
      vector: service.stateVector(document.bytes),
    });
  }
  return ok({ revisions: accepted, documents });
}

/**
 * Accepts one changeset with the text work of its notes.
 *
 * This is the one door of an accepted text. Every writer calls it: the
 * changeset operation, a restore from History or Trash, an import, and the link
 * rewrites of a move. It reads the documents of the changed notes, applies
 * their work, and writes the revisions and the documents in the one savepoint
 * of `accept`.
 */
export async function acceptWithDocuments(
  service: DocumentService,
  tx: WorkspaceTransaction,
  actor: Actor,
  input: ChangesetInput,
  digest: string,
  superseded: readonly SupersededHead[] = [],
): Promise<Result<AcceptedChangeset>> {
  const noteIds = [
    ...new Set(
      input.revisions
        .filter((revision) => revision.content.kind === 'markdown')
        .map((revision) => revision.fileId),
    ),
  ];
  const fileIds = [
    ...new Set(input.revisions.map((revision) => revision.fileId)),
  ];
  const heads = await tx.headStates(fileIds);
  const folders = await guardReadOnlyFolders(tx, actor, heads, input.revisions);
  if (!folders.ok) return folders;
  const requestWork = startWork(service);
  const work = await acceptDocumentWork(
    service,
    await tx.documents(noteIds),
    heads,
    input.revisions,
    new Map(),
    requestWork,
  );
  if (!work.ok) return work;
  const outcome = await tx.accept(
    actor,
    {
      ...input,
      revisions: work.value.revisions,
      documents: work.value.documents,
    },
    digest,
    superseded,
    requestWork,
  );
  if (outcome.ok) await folders.value.follow();
  return outcome;
}
