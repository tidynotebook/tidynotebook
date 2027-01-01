/** The saves that wait after one that the server accepted. */
import {
  rebasedPath,
  type PathKind,
  type PlacedPath,
} from '@tidynotebook/core';
import type { LocalChange } from '@tidynotebook/sync';
import type { CheckpointRow, FileRow, QueueRow } from '../database.ts';
import { validateAcceptedFile, validateCheckpoint } from '../migrations.ts';
import { draftBase, draftsOfFile, type LocalStoreContext } from './shared.ts';

type WaitingRevision = QueueRow['input']['revisions'][number];

const kindOf = ({ content }: WaitingRevision): PathKind =>
  content.kind === 'markdown' ? 'note' : 'attachment';

/** The path of work that builds on a version which the server placed. */
const pathAfter = (path: string, place: PlacedPath, kind: PathKind): string => {
  const own = path.normalize('NFC');
  const next = rebasedPath(own, place, kind);
  return next === own ? path : next;
};

/** One accepted save, with the row of its file before the answer. */
export type AcceptedSave = {
  readonly entry: QueueRow;
  readonly checkpoint: CheckpointRow;
  /** The path of the save in the answer of the server, or `null` without one. */
  readonly answered: string | null;
  readonly before: FileRow | null;
};

/**
 * The path that the server stored with the save. The feed proves a save whose
 * answer is lost, and the path is then the one that the feed brought.
 */
const placeOf = ({ checkpoint, answered, before }: AcceptedSave): string => {
  const isHead = before?.acceptedHeadRevisionId === checkpoint.revisionId;
  const served = isHead ? (before.acceptedPath ?? before.trashPath) : undefined;
  return answered ?? served ?? checkpoint.path.normalize('NFC');
};

/**
 * Gives one waiting version the place of the version before it, and answers its
 * new path. The version holds the path that its save has on this device: a save
 * that already left keeps the path of its request.
 */
async function placeVersion(
  ctx: LocalStoreContext,
  { accountId, workspaceId }: QueueRow,
  revision: WaitingRevision,
  parent: PlacedPath,
  places: Map<string, PlacedPath>,
): Promise<string> {
  const stored: unknown = await ctx.tables.checkpoints.get([
    ctx.serverOrigin,
    accountId,
    workspaceId,
    revision.id,
  ]);
  const version = stored === undefined ? null : validateCheckpoint(stored);
  const own = version?.path ?? revision.path;
  const path = pathAfter(own, parent, kindOf(revision));
  places.set(revision.id, {
    submitted: own.normalize('NFC'),
    accepted: path.normalize('NFC'),
  });
  if (version !== null && path !== own)
    await ctx.tables.checkpoints.put({ ...version, path });
  return path;
}

/** Gives the file row and the drafts the place of the version they build on. */
async function placeWork(
  ctx: LocalStoreContext,
  { checkpoint, before }: AcceptedSave,
  places: ReadonlyMap<string, PlacedPath>,
): Promise<boolean> {
  const { accountId, workspaceId, fileId, revisionId } = checkpoint;
  const { acceptedFiles, drafts } = ctx.tables;
  const localHead = before?.localHeadRevisionId ?? revisionId;
  const local = places.get(localHead);
  if (local !== undefined && localHead !== revisionId) {
    const file = validateAcceptedFile(
      await acceptedFiles.get([
        ctx.serverOrigin,
        accountId,
        workspaceId,
        fileId,
      ]),
    );
    if (file.path.normalize('NFC') === local.submitted)
      await acceptedFiles.put({ ...file, path: local.accepted ?? file.path });
  }
  let isChanged = false;
  for (const draft of await draftsOfFile(ctx, accountId, workspaceId, fileId)) {
    const base = draftBase(draft);
    const place = base === null ? undefined : places.get(base);
    // `pathOnBase` reads the path of this draft until the feed brings the save.
    const isCarried =
      base === revisionId &&
      base === localHead &&
      draft.path === checkpoint.path;
    if (place === undefined || isCarried) continue;
    const path = pathAfter(draft.path, place, 'note');
    if (path === draft.path) continue;
    await drafts.put({ ...draft, path });
    isChanged = true;
  }
  return isChanged;
}

/**
 * The unsent saves that follow an accepted one, with the head that they name
 * from now on: the accepted save.
 *
 * The server can store that save in the folder or with the name of another
 * device. The saves after it then take that part too, unless they changed it
 * themselves. So they name only what this device changed, and the next change of
 * another device stays. The versions and the drafts of the note follow.
 * `rebasedQueue` takes the changed rows, which the caller writes one time.
 *
 * The feed can move the accepted head first. A note still follows its own
 * saves then. An attachment keeps the older head, so its deletion cannot
 * remove content that this device never saw.
 */
export async function advanceFollowers(
  ctx: LocalStoreContext,
  save: AcceptedSave,
  laterQueue: readonly QueueRow[],
  rebasedQueue: Map<string, QueueRow>,
  changes: LocalChange[],
): Promise<void> {
  const { entry, checkpoint, before } = save;
  const placedPath = placeOf(save);
  const { fileId, revisionId } = checkpoint;
  const named = entry.input.expectedHeads[fileId] ?? null;
  const previousHead = before?.acceptedHeadRevisionId ?? null;
  const submitted = checkpoint.path.normalize('NFC');
  const isPlaced = placedPath !== submitted;
  const places = new Map<string, PlacedPath>([
    [revisionId, { submitted, accepted: placedPath }],
  ]);
  for (const later of laterQueue) {
    const row = rebasedQueue.get(later.mutationId) ?? later;
    const expected = row.input.expectedHeads[fileId];
    const follows = (revision: WaitingRevision): boolean =>
      expected === previousHead ||
      (revision.content.kind === 'markdown' && expected === named);
    const revisions: WaitingRevision[] = [];
    let isFollower = false;
    let advances = true;
    for (const revision of row.input.revisions) {
      const parent =
        revision.fileId === fileId
          ? revision.parents.map((id) => places.get(id)).find(Boolean)
          : undefined;
      if (parent === undefined) {
        revisions.push(revision);
        continue;
      }
      isFollower = true;
      advances &&= follows(revision);
      let { path } = revision;
      if (isPlaced && advances && row.state !== 'conflict')
        path = await placeVersion(ctx, row, revision, parent, places);
      else places.set(revision.id, { submitted: path, accepted: path });
      revisions.push({ ...revision, path });
    }
    if (!isFollower || !advances) continue;
    if (row.state !== 'pending' || row.digest !== null) continue;
    rebasedQueue.set(row.mutationId, {
      ...row,
      input: {
        ...row.input,
        expectedHeads: { ...row.input.expectedHeads, [fileId]: revisionId },
        revisions,
      },
    });
  }
  if (!isPlaced || !(await placeWork(ctx, save, places))) return;
  const { accountId, workspaceId } = entry;
  changes.push({ accountId, workspaceId, fileId, kind: 'draft' });
}
