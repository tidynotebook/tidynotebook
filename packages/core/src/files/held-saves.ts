/**
 * The saves of a changeset that the workspace already holds.
 *
 * A device can lose the answer to a save and send the same revision again
 * under another mutation identity, where no receipt finds it. The workspace
 * then answers with the stored revision. It writes no second revision and
 * moves no head.
 */
import type { Actor } from '../identity/actor.ts';
import { contentDigest } from './digest.ts';
import { sameBytes } from './documents.ts';
import { joinedAppAccess } from './read-only.ts';
import {
  fail,
  ok,
  type AcceptedChangeset,
  type AcceptedRevision,
  type AppAccessChange,
  type ChangesetInput,
  type HeldSaves,
  type Result,
  type RevisionInput,
  type RequestWork,
} from './model.ts';
import {
  type DocumentService,
  type StoredDocument,
  type StoredSave,
  type WorkspaceTransaction,
  type WorkTally,
} from './ports.ts';

/**
 * Whether a stored revision holds the content that the request carries.
 *
 * An attachment and a text that the workspace writes have a digest to
 * compare. The save of a device carries an update and no digest of its text,
 * because the workspace derives the text. Its content is the same when the
 * document of the note already holds all of that update, so accepting it
 * again can lose no text.
 */
async function holdsContent(
  service: DocumentService,
  revision: RevisionInput,
  stored: StoredSave,
  document: StoredDocument | undefined,
  tally: WorkTally,
): Promise<boolean> {
  const { content } = revision;
  if (content.kind === 'attachment')
    return (
      stored.epoch === null &&
      stored.deleted === revision.deleted &&
      stored.digest === content.digest
    );
  const { epoch, work } = content.document;
  if (stored.epoch !== epoch || document?.epoch !== epoch) return false;
  if (revision.deleted) return stored.deleted;
  if (work.kind === 'none') return true;
  if (work.kind === 'text')
    return stored.digest === (await contentDigest(work.text));
  const applied = service.apply(document.bytes, work.update, tally);
  return (
    applied.ok &&
    sameBytes(applied.value.state, service.observe(document.bytes))
  );
}

/** Whether a stored revision is the save that the actor sends again. */
async function isHeld(
  service: DocumentService,
  actor: Actor,
  revision: RevisionInput,
  stored: StoredSave,
  document: StoredDocument | undefined,
  tally: WorkTally,
): Promise<boolean> {
  return (
    stored.actorAccountId === actor.accountId &&
    stored.fileId === revision.fileId &&
    stored.path === revision.path &&
    stored.parents.length === revision.parents.length &&
    stored.parents.every((parent, at) => parent === revision.parents[at]) &&
    (await holdsContent(service, revision, stored, document, tally))
  );
}

/**
 * Separates the held saves of a changeset from the new ones.
 *
 * The held saves of a file come before its new ones, because a new save names
 * the one before it as its parent. The device wrote the new saves after the
 * last held one, so that revision is the head that they expect.
 *
 * A stored identity that is not the same save stays in the changeset, where
 * the graph check refuses it. `merged` is false in the answer, because a save
 * that arrives again joins no work and must not ask for a Review.
 */
export async function separateHeldSaves(
  service: DocumentService,
  tx: WorkspaceTransaction,
  actor: Actor,
  input: ChangesetInput,
  storedIds: readonly string[],
  work: RequestWork,
): Promise<
  Result<{ readonly input: ChangesetInput; readonly held: HeldSaves | null }>
> {
  const saves = await tx.storedSaves(storedIds);
  const documents = await tx.documents([
    ...new Set([...saves.values()].map((save) => save.fileId)),
  ]);
  const lastHeld = new Map<string, string>();
  const filesWithNewWork = new Set<string>();
  const added: RevisionInput[] = [];
  const held: AcceptedRevision[] = [];
  let appAccess: AppAccessChange | undefined;
  let cursor = 0n;
  for (const revision of input.revisions) {
    const { fileId } = revision;
    const open = await work.open(fileId);
    if (!open.ok) return open;
    const before = lastHeld.get(fileId);
    if (before !== undefined && !filesWithNewWork.has(fileId))
      if (!revision.parents.includes(before))
        return fail('invalid_graph', [fileId]);
    const stored = saves.get(revision.id);
    const document = documents.get(fileId);
    if (
      stored === undefined ||
      filesWithNewWork.has(fileId) ||
      !(await isHeld(service, actor, revision, stored, document, work))
    ) {
      filesWithNewWork.add(fileId);
      added.push(revision);
      continue;
    }
    lastHeld.set(fileId, revision.id);
    const { cursor: acceptedAt, appAccess: changed, ...accepted } = stored;
    appAccess = joinedAppAccess(
      appAccess,
      changed && {
        ...changed,
        openedFileIds: changed.openedFileIds.filter((id) => id === fileId),
      },
    );
    if (BigInt(acceptedAt) > cursor) cursor = BigInt(acceptedAt);
    held.push({
      ...accepted,
      acceptedState:
        document === undefined ? null : service.observe(document.bytes),
      merged: false,
    });
  }
  if (held.length === 0) return ok({ input, held: null });
  return ok({
    input: {
      ...input,
      expectedHeads: Object.fromEntries(
        [...filesWithNewWork].map((fileId) => [
          fileId,
          lastHeld.get(fileId) ?? input.expectedHeads[fileId] ?? null,
        ]),
      ),
      revisions: added,
    },
    held: {
      order: input.revisions.map((revision) => revision.id),
      revisions: held,
      cursor: cursor.toString(),
      appAccess,
    },
  });
}

/** The answer to a request whose every save the workspace already holds. */
export function heldOutcome(
  mutationId: string,
  held: HeldSaves,
): AcceptedChangeset {
  return {
    mutationId,
    revisionIds: held.order,
    cursor: held.cursor,
    revisions: held.revisions,
    superseded: [],
    ...(held.appAccess === undefined ? {} : { appAccess: held.appAccess }),
  };
}

/**
 * The accepted revisions of an answer, in the order of the request.
 *
 * A device reads the answer by position, so each held save stands where the
 * request named it. A revision that the workspace added itself keeps its
 * place among the written ones.
 */
export function answeredRevisions(
  held: HeldSaves | null | undefined,
  written: readonly AcceptedRevision[],
): readonly AcceptedRevision[] {
  if (held === null || held === undefined) return written;
  const heldById = new Map(
    held.revisions.map((revision) => [revision.revisionId, revision]),
  );
  const answered: AcceptedRevision[] = [];
  let next = 0;
  for (const revisionId of held.order) {
    const save = heldById.get(revisionId);
    if (save !== undefined) {
      answered.push(save);
      continue;
    }
    const end =
      written.findIndex((revision) => revision.revisionId === revisionId) + 1;
    answered.push(...written.slice(next, end));
    next = Math.max(next, end);
  }
  return [...answered, ...written.slice(next)];
}
