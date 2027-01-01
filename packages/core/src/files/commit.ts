/**
 * The one use case that accepts a change of workspace content.
 *
 * Every write of a file goes through this function: a create, an edit, a
 * rename, a delete, a named checkpoint, and a folder change. The single file
 * HTTP operations build a one file changeset and call it, so there is one
 * place that decides whether a change is accepted and one place that keeps the
 * transaction order.
 *
 * The order below is the design's order, and no check is skipped when an
 * earlier one passed:
 *
 * ```text
 * take the workspace lock                                    (store.transact)
 * check current role and grants
 * read the actor bound receipt
 *   same digest    -> return the stored outcome
 *   other digest   -> mutation_reused
 * check purge markers                                       (one query)
 * check paths and set aside each save that the workspace already holds
 *   no save is left -> return the stored saves, and write nothing
 * rebase each stale update on its current head
 *   across a deletion boundary -> stale_head
 * check every Markdown text and its digest
 * accept: lock the affected files in identifier order, then write content,
 *   revisions, heads, indexes, cursor, and receipt            (one write)
 * remove the side records of every deleted file
 * ```
 *
 * The workspace lock serializes every write of one workspace, so the checks
 * above cannot be overtaken between the read and the write. The row locks of
 * the affected files are taken inside `accept`, in identifier order, which is
 * what keeps two changesets that share files free of a deadlock.
 *
 * The receipt is read before the heads and before the quota, because a first
 * attempt that the client never saw may already have changed both. A replay
 * still passes the role and grant check first, so a replay never grants access
 * that the actor has since lost.
 */
import { authorize, type Actor } from '../identity/actor.ts';
import { contentDigest } from './digest.ts';
import { acceptDocumentWork, separateTrashRestores } from './documents.ts';
import { guardReadOnlyFolders, joinedAppAccess } from './read-only.ts';
import { followFolderLinks } from '../publications/follow-folder.ts';
import { replayedOutcome } from './replay.ts';
import { validateGraph } from './graph.ts';
import { heldOutcome, separateHeldSaves } from './held-saves.ts';
import { startWork } from './request-work.ts';
import {
  fail,
  ok,
  type AcceptedChangeset,
  type ChangesetInput,
  type Result,
  type RevisionInput,
  type SupersededHead,
  type StoredRevisionInput,
} from './model.ts';
import { normalizePath, type PathKind } from './path.ts';
import type {
  HeadState,
  WorkspaceStore,
  WorkspaceTransaction,
} from './ports.ts';

/**
 * The largest number of files that one changeset may touch.
 *
 * The design states this limit for a folder operation. It applies to every
 * changeset, because the server has no way to tell a folder rename from any
 * other batch and the cost is the same.
 */
export const maxFilesPerChangeset = 1000;

/** The path rule that the content kind of a revision selects. */
function pathKind(revision: RevisionInput): PathKind {
  return revision.content.kind === 'markdown' ? 'note' : 'attachment';
}

/** The files that a changeset changes, sorted, without repetition. */
function changedFiles(input: ChangesetInput): readonly string[] {
  return [
    ...new Set(input.revisions.map((revision) => revision.fileId)),
  ].sort();
}

/**
 * Normalizes every submitted path.
 *
 * The accepted path is the NFC form, so the composed and the decomposed
 * spelling of one name cannot become two files. The client keeps its own
 * spelling in the request, and the digest of that request stays what the
 * client sent; only the stored path is normalized.
 */
function normalizeRevisions(
  input: ChangesetInput,
): Result<readonly RevisionInput[]> {
  const revisions: RevisionInput[] = [];
  for (const revision of input.revisions) {
    const path = normalizePath(revision.path, pathKind(revision));
    if (!path.ok) return fail('invalid_path', [revision.fileId]);
    revisions.push(
      path.value === revision.path
        ? revision
        : { ...revision, path: path.value },
    );
  }
  return ok(revisions);
}

/** The reads that the checks of a submission need. */
type SubmissionReads = Pick<
  WorkspaceTransaction,
  'purgedFiles' | 'headStates' | 'parents' | 'revisionPaths'
>;

/**
 * Reads the stored revisions that the submission refers to.
 *
 * Every parent, every expected head and every current head is resolved to the
 * file that owns it, so `validateGraph` can reject a parent of another file
 * and can see that a file already has stored history. The submitted
 * identifiers of a file with a head join the same query, which finds a save
 * that the workspace already holds. A file without a head holds none.
 */
async function knownRevisions(
  tx: SubmissionReads,
  input: ChangesetInput,
  heads: ReadonlyMap<string, HeadState>,
): Promise<ReadonlyMap<string, string>> {
  const submitted = new Set(input.revisions.map((revision) => revision.id));
  const wanted = new Set<string>();
  for (const revision of input.revisions) {
    if (heads.has(revision.fileId)) wanted.add(revision.id);
    for (const parent of revision.parents)
      if (!submitted.has(parent)) wanted.add(parent);
  }
  for (const head of Object.values(input.expectedHeads))
    if (head !== null && !submitted.has(head)) wanted.add(head);
  const known = new Map(wanted.size === 0 ? [] : await tx.parents([...wanted]));
  for (const [fileId, head] of heads) known.set(head.revisionId, fileId);
  return known;
}

/** A submission with stored paths, and what the workspace holds of it. */
type CheckedSubmission = {
  readonly input: ChangesetInput;
  readonly heads: ReadonlyMap<string, HeadState>;
  readonly known: ReadonlyMap<string, string>;
};

/** Checks the files, the paths and the preconditions of a submission. */
async function checkSubmission(
  tx: SubmissionReads,
  input: ChangesetInput,
  fileIds: readonly string[],
): Promise<Result<CheckedSubmission>> {
  const purged = await tx.purgedFiles(fileIds);
  if (purged.length > 0) return fail('purged', purged);

  const normalized = normalizeRevisions(input);
  if (!normalized.ok) return normalized;

  const stated = checkPreconditions(input.expectedHeads, fileIds);
  if (!stated.ok) return stated;

  const submitted = { ...input, revisions: normalized.value };
  const heads = await tx.headStates(fileIds);
  const known = await knownRevisions(tx, submitted, heads);
  return ok({ input: submitted, heads, known });
}

/** The submitted revisions that the workspace already stores. */
function storedRevisions({
  input,
  known,
}: CheckedSubmission): readonly string[] {
  return input.revisions
    .map((revision) => revision.id)
    .filter((revisionId) => known.has(revisionId));
}

/** A rebased changeset and the heads that it passed. */
type RebaseResult = {
  readonly input: ChangesetInput;
  readonly superseded: readonly SupersededHead[];
};

/**
 * Checks that the changeset states one precondition for each changed file.
 *
 * The changeset must state a precondition for every file it changes: either
 * the head the client saw, or `null` for a file that must not exist yet. A
 * missing precondition is a defect of the caller rather than a conflict, so it
 * is `invalid_graph`. The HTTP adapter answers 428 before it reaches this
 * function, because there a missing `If-Match` is a request that has to be
 * repeated with a precondition.
 *
 * A precondition for a file that the changeset does not change is rejected as
 * well. Such a file is not locked by this transaction, so the answer would not
 * mean anything by the time the changeset commits.
 */
function checkPreconditions(
  expected: ChangesetInput['expectedHeads'],
  fileIds: readonly string[],
): Result<void> {
  const changed = new Set(fileIds);
  for (const fileId of Object.keys(expected))
    if (!changed.has(fileId)) return fail('invalid_graph', [fileId]);
  const missing = fileIds.filter((fileId) => !Object.hasOwn(expected, fileId));
  if (missing.length > 0) return fail('invalid_graph', missing);
  return ok(undefined);
}

/**
 * Rebases each stale update chain on the accepted head.
 *
 * A create and an update are different operations. A create that finds an
 * existing head, or an update that finds no head, fails instead of changing
 * operation type during a rebase.
 *
 * Three rules keep a rebase from removing content. All three answer
 * `stale_head`, which the client answers by reading the current state:
 *
 * - A deletion boundary is never crossed upwards. When the head is a
 *   tombstone and the changeset carries an update or a rename, the file is
 *   deleted and the save would resurrect it with text that predates the
 *   deletion.
 * - A deletion boundary is never crossed downwards. When the changeset
 *   carries a deletion and the head moved past the precondition, the deletion
 *   would remove text that the client never saw.
 * - The path of the head survives. A rebased update keeps the folder and the
 *   name of the current head, so a move or a rename made elsewhere is not
 *   reverted. The submitted folder or name wins only when the client changed
 *   that part in this save, which shows as a part that differs from the path
 *   of the head the client saw. A later save of the same file follows the save
 *   before it in the same way.
 *
 * Every file whose head moved is reported in `superseded`, so the answer of an
 * accepted rebase says which head became a history entry.
 */
async function rebaseHeads(
  tx: SubmissionReads,
  input: ChangesetInput,
  heads: ReadonlyMap<string, HeadState>,
  preconditionMode: PreconditionMode,
): Promise<Result<RebaseResult>> {
  const expected = input.expectedHeads;
  const fileIds = changedFiles(input);
  const headId = (fileId: string): string | null =>
    heads.get(fileId)?.revisionId ?? null;
  if (preconditionMode === 'strict') {
    const stale = fileIds.filter(
      (fileId) => headId(fileId) !== expected[fileId],
    );
    if (stale.length > 0) return fail('stale_head', stale);
  }
  const changedOperation = fileIds.filter((fileId) => {
    const current = headId(fileId);
    const submitted = expected[fileId] ?? null;
    return current !== submitted && (current === null || submitted === null);
  });
  if (changedOperation.length > 0) return fail('stale_head', changedOperation);

  // Only a file whose head moved is rebased. The tip of the submitted chain
  // decides whether this changeset deletes the file, because that revision
  // becomes the new head.
  const moved = fileIds.filter((fileId) => {
    const current = headId(fileId);
    return current !== null && current !== (expected[fileId] ?? null);
  });
  const tips = new Map<string, RevisionInput>();
  for (const revision of input.revisions) tips.set(revision.fileId, revision);
  // An attachment keeps the old boundary: a stale deletion of one, and a
  // stale save over one, are refused. A note crosses the boundary, because
  // its document decides the outcome: new text for a note in Trash is
  // refused, and a deletion is refused only when it would hide work that the
  // device has not seen.
  const boundary = moved.filter((fileId) => {
    const head = heads.get(fileId);
    const tip = tips.get(fileId);
    if (head === undefined || tip === undefined) return false;
    if (tip.content.kind === 'markdown') return false;
    return head.deleted || tip.deleted;
  });
  if (boundary.length > 0) return fail('stale_head', boundary);

  const seenPaths = await tx.revisionPaths(
    moved
      .map((fileId) => expected[fileId] ?? null)
      .filter((head): head is string => head !== null),
  );
  const placed = new Map<string, PlacedPath>();
  const revisions = input.revisions.map((revision) => {
    const { fileId } = revision;
    const before = placed.get(fileId);
    const current = headId(fileId);
    const seen = expected[fileId] ?? null;
    const path = rebasedPath(
      revision.path,
      before ?? {
        submitted: seen === null ? undefined : seenPaths.get(seen),
        accepted: heads.get(fileId)?.path,
      },
    );
    placed.set(fileId, { submitted: revision.path, accepted: path });
    if (before === undefined && current !== seen)
      return { ...revision, parents: current === null ? [] : [current], path };
    return path === revision.path ? revision : { ...revision, path };
  });
  const superseded: SupersededHead[] = moved.map((fileId) => {
    const current = headId(fileId);
    const tip = tips.get(fileId);
    if (current === null || tip === undefined)
      throw new Error('Tidy Notebook: a moved head named no revision.');
    return {
      fileId,
      previousHeadRevisionId: current,
      acceptedRevisionId: tip.id,
    };
  });
  return ok({
    input: {
      ...input,
      expectedHeads: Object.fromEntries(
        fileIds.map((fileId) => [fileId, headId(fileId)]),
      ),
      revisions,
    },
    superseded,
  });
}

/** One version of a file: the path that the client named, and the stored one. */
type PlacedPath = {
  readonly submitted: string | undefined;
  readonly accepted: string | undefined;
};

/**
 * The path that one revision of a rebased changeset takes.
 *
 * The path of a note is content: a rename is a revision like any other. A
 * stale save that kept its own path would therefore revert a rename made on
 * another device. The version before it decides the folder and the name, each
 * on its own, unless this save changed that part itself, which shows as a part
 * that differs from the path that the client gave that version. So a rename on
 * one device and a move on another one both stay. For the first save of a file,
 * that version is the head the client saw, and the current head stands in its
 * place. A client that sends several saves of one file repeats the old path in
 * each of them, so each later save follows the save before it.
 *
 * Without the path the client saw there is no way to tell a rename in this
 * save from a path that the client only carried along, so the submitted path
 * stays.
 */
function rebasedPath(
  path: string,
  { submitted, accepted }: PlacedPath,
): string {
  if (submitted === undefined || accepted === undefined) return path;
  const [folder, name] = pathParts(path);
  const [seenFolder, seenName] = pathParts(submitted);
  const [nowFolder, nowName] = pathParts(accepted);
  return (
    (folder === seenFolder ? nowFolder : folder) +
    (name === seenName ? nowName : name)
  );
}

/** The folder of a path with its last slash, and the name after it. */
function pathParts(path: string): readonly [folder: string, name: string] {
  const start = path.lastIndexOf('/') + 1;
  return [path.slice(0, start), path.slice(start)];
}

/**
 * Checks the submitted Markdown of every revision.
 *
 * Three rules apply, and all three answer `invalid_content`:
 *
 * - The text must be well formed. A lone surrogate becomes U+FFFD when the
 *   value is encoded as UTF-8, so the stored bytes would differ from the
 *   submitted string and the digest would never match again.
 * - A note tombstone carries no text. A deletion that carried Markdown would
 *   add content while it claims to remove a file, and the quota rule that
 *   keeps a full workspace manageable reserves capacity for operations that
 *   add nothing. The revision before the tombstone still holds the content.
 * - The text must match its declared digest. Content is addressed by digest
 *   and deduplicated inside a workspace, so a revision that declared the
 *   digest of other stored bytes would resolve to those bytes instead of the
 *   submitted text. Storage checks this as well; this check keeps the wrong
 *   content out of storage in the first place.
 */
async function checkContent(
  revisions: readonly StoredRevisionInput[],
): Promise<Result<void>> {
  const wrong: string[] = [];
  for (const revision of revisions) {
    const content = revision.content;
    if (content.kind !== 'markdown') continue;
    if (
      !content.text.isWellFormed() ||
      (revision.deleted && content.text !== '')
    ) {
      wrong.push(revision.fileId);
      continue;
    }
    const digest = await contentDigest(content.text);
    if (digest !== content.digest.toLowerCase()) wrong.push(revision.fileId);
  }
  if (wrong.length > 0) return fail('invalid_content', wrong);
  return ok(undefined);
}

/** How a changeset treats a head that is not the one that it expects. */
export type PreconditionMode = 'rebase' | 'strict';

/** The revisions that a changeset would write, and the heads before them. */
export type PlannedChangeset = {
  readonly revisions: readonly RevisionInput[];
  readonly heads: ReadonlyMap<string, HeadState>;
};

/**
 * What a changeset would write now, or `null` when it cannot commit or when
 * the workspace already holds a part of it.
 *
 * It reads no text and no document, and it writes nothing. The commit decides
 * again under the workspace lock.
 */
export async function planChangeset(
  tx: SubmissionReads &
    Pick<WorkspaceTransaction, 'role' | 'receipt' | 'takenPaths'>,
  actor: Actor,
  input: ChangesetInput,
  preconditionMode: PreconditionMode,
): Promise<PlannedChangeset | null> {
  const fileIds = changedFiles(input);
  if (fileIds.length === 0 || fileIds.length > maxFilesPerChangeset)
    return null;
  const role = await tx.role();
  if (role === null || !authorize(actor, input.workspaceId, role, 'write').ok)
    return null;
  if ((await tx.receipt(input.mutationId, actor.accountId)) !== null)
    return null;
  const checked = await checkSubmission(tx, input, fileIds);
  if (!checked.ok || storedRevisions(checked.value).length > 0) return null;
  const { heads, known } = checked.value;
  const rebased = await rebaseHeads(
    tx,
    checked.value.input,
    heads,
    preconditionMode,
  );
  if (!rebased.ok) return null;
  const { revisions } = rebased.value.input;
  if (!validateGraph(revisions, known).ok) return null;
  const tips = new Map(revisions.map((tip) => [tip.fileId, tip]));
  const ownPaths = new Set([...heads.values()].map(({ path }) => path));
  const newPaths = [...tips.values()]
    .filter(({ deleted, path }) => !deleted && !ownPaths.has(path))
    .map(({ path }) => path);
  if ((await tx.takenPaths(newPaths)).length > 0) return null;
  return { revisions, heads };
}

/**
 * Accepts one changeset, or reports why it cannot be accepted.
 *
 * `digest` is the request digest of the operation that produced this
 * changeset. It decides whether a retry of the same mutation identity is the
 * same operation.
 *
 * Strict preconditions refuse any head that moved under the workspace lock.
 * Conditional writes use this mode; device sync keeps the default rebase.
 */
export async function commitChangeset(
  store: WorkspaceStore,
  actor: Actor,
  input: ChangesetInput,
  digest: string,
  preconditionMode: PreconditionMode = 'rebase',
): Promise<Result<AcceptedChangeset>> {
  // A changeset with no revision changes nothing, and a changeset over the
  // file limit is refused before any query, so an oversized request cannot
  // make the server do unbounded work.
  if (input.revisions.length === 0) return fail('invalid_graph');
  const fileIds = changedFiles(input);
  if (fileIds.length > maxFilesPerChangeset)
    return fail('too_many_files', fileIds);

  return store.transact<Result<AcceptedChangeset>>(
    actor,
    input.workspaceId,
    async (tx) => {
      const role = await tx.role();
      if (role === null) return fail<AcceptedChangeset>('forbidden');
      // Every changeset writes, including a deletion, so one action decides.
      const permitted = authorize(actor, input.workspaceId, role, 'write');
      if (!permitted.ok) return fail<AcceptedChangeset>('forbidden');

      const receipt = await tx.receipt(input.mutationId, actor.accountId);
      if (receipt !== null) {
        // The stored outcome is returned even when the heads have moved on, so a
        // client that lost the answer can retry without a conflict.
        if (receipt.digest === digest && receipt.outcome !== null)
          return ok(replayedOutcome(receipt.outcome));
        return fail<AcceptedChangeset>('mutation_reused', fileIds);
      }

      const checked = await checkSubmission(tx, input, fileIds);
      if (!checked.ok) return checked;
      const { input: submitted, heads, known } = checked.value;
      const storedIds = storedRevisions(checked.value);
      const work = startWork(store.documents);
      const separated =
        storedIds.length === 0 || preconditionMode === 'strict'
          ? ok({ input: submitted, held: null })
          : await separateHeldSaves(
              store.documents,
              tx,
              actor,
              submitted,
              storedIds,
              work,
            );
      if (!separated.ok) return separated;
      const { held } = separated.value;
      // The held saves are their own receipt: the same request finds them
      // again. A write here would grow the storage of an owner without a
      // bound, or refuse an owner who is over the limit.
      if (held !== null && separated.value.input.revisions.length === 0)
        return ok(replayedOutcome(heldOutcome(input.mutationId, held)));

      const { revisions, restores } = separateTrashRestores(
        separated.value.input.revisions,
      );
      const rebased = await rebaseHeads(
        tx,
        { ...separated.value.input, revisions },
        heads,
        preconditionMode,
      );
      if (!rebased.ok) return rebased;
      const accepted = rebased.value.input;

      const folders = await guardReadOnlyFolders(
        tx,
        actor,
        heads,
        accepted.revisions,
      );
      if (!folders.ok) return folders;

      const graph = validateGraph(accepted.revisions, known);
      if (!graph.ok) return graph;

      // The text work of every note in this changeset applies here, against
      // the documents that the workspace holds, and the accepted text of each
      // revision comes from the result.
      const documents = await acceptDocumentWork(
        store.documents,
        await tx.documents(
          accepted.revisions
            .filter((revision) => revision.content.kind === 'markdown')
            .map((revision) => revision.fileId),
        ),
        // No write runs between the head read and this step. The workspace
        // lock keeps its head state current, so the document reads the same
        // map.
        heads,
        accepted.revisions,
        restores,
        work,
      );
      if (!documents.ok) return documents;

      const content = await checkContent(documents.value.revisions);
      if (!content.ok) return content;

      const outcome = await tx.accept(
        actor,
        {
          ...accepted,
          revisions: documents.value.revisions,
          documents: documents.value.documents,
          held,
          appAccess: joinedAppAccess(held?.appAccess, folders.value.appAccess),
        },
        digest,
        rebased.value.superseded,
        work,
      );
      if (!outcome.ok) return outcome;
      await folders.value.follow();
      await followFolderLinks(
        tx,
        input.deviceId,
        heads,
        documents.value.revisions,
      );

      // The last revision of a file in the submission is its new head, so a file
      // is deleted when that revision is a tombstone.
      const tips = new Map<string, boolean>();
      for (const revision of documents.value.revisions)
        tips.set(revision.fileId, revision.deleted);
      const deleted = [...tips.entries()]
        .filter(([, gone]) => gone)
        .map(([fileId]) => fileId);
      if (deleted.length > 0) await tx.onFilesDeleted(deleted);
      return outcome;
    },
    { workload: 'changeset' },
  );
}
