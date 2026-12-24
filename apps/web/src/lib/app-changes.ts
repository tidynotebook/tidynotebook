/**
 * The rows of the page that lists what a connected app changed.
 *
 * An app often saves one note many times. The page shows those versions as one
 * row, from the text before the first one to the text after the last one, and
 * one Undo goes back over all of them. A version of another writer between two
 * versions of the app starts a new row, so an undo never crosses the work of
 * a person.
 */
import type {
  AcceptedRevision,
  ConnectedAppChange,
} from '@tidynotebook/api-client';
import { baseNameOf, displayNoteName, folderOf } from './note-name.ts';

export type AppRun = {
  /** The newest version of the row, which also names the row. */
  readonly newest: ConnectedAppChange;
  readonly oldest: ConnectedAppChange;
  /** The number of versions that the app itself made. */
  readonly count: number;
  /** The number of other notes whose links follow a move of this note. */
  readonly linked: number;
};

/** The versions that came only from an undo of this page, by file. */
export type CarriedHeads = ReadonlyMap<string, string>;

export type AppUndo =
  | {
      readonly kind: 'restore';
      readonly revisionId: string;
      readonly path: string;
    }
  | { readonly kind: 'trash' };

export type AppRunState = 'ready' | 'undone' | 'changed' | 'nothing';

function fileKey(change: { workspaceId: string; fileId: string }): string {
  return `${change.workspaceId}/${change.fileId}`;
}

/** Joins the versions of one file that follow each other, newest first. */
export function appRuns(
  changes: readonly ConnectedAppChange[],
): readonly AppRun[] {
  const linked = new Map<string, number>();
  for (const { linkUpdate, changesetId } of changes)
    if (linkUpdate) linked.set(changesetId, (linked.get(changesetId) ?? 0) + 1);
  const runs: ConnectedAppChange[][] = [];
  const open = new Map<string, ConnectedAppChange[]>();
  for (const change of changes) {
    const run = open.get(fileKey(change));
    if (run?.at(-1)?.before?.revisionId === change.revisionId) {
      run.push(change);
      continue;
    }
    const started = [change];
    open.set(fileKey(change), started);
    runs.push(started);
  }
  return runs.flatMap((run) => {
    const [newest] = run;
    const oldest = run.at(-1);
    const own = run.filter((change) => !change.linkUpdate);
    if (newest === undefined || oldest === undefined || own.length === 0)
      return [];
    return {
      newest,
      oldest,
      count: own.length,
      linked: own.reduce(
        (sum, { changesetId }) => sum + (linked.get(changesetId) ?? 0),
        0,
      ),
    };
  });
}

/** What an undo of the row does, or null when it would change nothing. */
export function undoOf({ newest, oldest }: AppRun): AppUndo | null {
  const { before } = oldest;
  if (before === null || before.deleted)
    return newest.deleted || newest.kind === 'attachment'
      ? null
      : { kind: 'trash' };
  return { kind: 'restore', revisionId: before.revisionId, path: before.path };
}

/** Whether the file still holds what the app wrote. */
export function runState(run: AppRun, carried: CarriedHeads): AppRunState {
  const { file, revisionId } = run.newest;
  const undo = undoOf(run);
  if (undo === null) return 'nothing';
  if (
    file.headRevisionId === revisionId ||
    file.headRevisionId === carried.get(fileKey(run.newest))
  )
    return 'ready';
  const undone =
    undo.kind === 'trash'
      ? file.deleted
      : file.restoredFrom === undo.revisionId;
  return undone ? 'undone' : 'changed';
}

/**
 * The list after an undo of one row.
 *
 * An undo of a move also writes the links of other notes back. Such a note
 * holds no work of a person after it, so its own row can still be undone.
 */
export function afterUndo(
  changes: readonly ConnectedAppChange[],
  carried: CarriedHeads,
  run: AppRun,
  accepted: readonly AcceptedRevision[],
): {
  readonly changes: readonly ConnectedAppChange[];
  readonly carried: CarriedHeads;
} {
  const undo = undoOf(run);
  const { workspaceId, fileId } = run.newest;
  const own = fileKey(run.newest);
  const heads = new Map<string, ConnectedAppChange['file']>();
  const nextCarried = new Map(carried);
  nextCarried.delete(own);
  for (const revision of accepted) {
    const key = fileKey({ workspaceId, fileId: revision.fileId });
    heads.set(key, {
      headRevisionId: revision.revisionId,
      path: revision.path,
      deleted: revision.deleted,
      restoredFrom:
        revision.fileId === fileId && undo?.kind === 'restore'
          ? undo.revisionId
          : null,
    });
    if (key === own) continue;
    const newest = changes.find((change) => fileKey(change) === key);
    const held =
      newest?.file.headRevisionId === newest?.revisionId ||
      newest?.file.headRevisionId === carried.get(key);
    if (
      newest !== undefined &&
      held &&
      revision.parents.includes(newest.file.headRevisionId)
    )
      nextCarried.set(key, revision.revisionId);
    else nextCarried.delete(key);
  }
  return {
    changes: changes.map((change) => {
      const file = heads.get(fileKey(change));
      return file === undefined ? change : { ...change, file };
    }),
    carried: nextCarried,
  };
}

/** The name of the note as the app left it. */
export function runName({ newest }: AppRun): string {
  return displayNoteName(baseNameOf(newest.path));
}

/** What the app did to the note, in a few words. */
export function runText({ newest, oldest, count, linked }: AppRun): string {
  const { before } = oldest;
  if (before === null)
    return newest.deleted ? 'Created, then moved to Trash' : 'Created';
  if (newest.deleted) return 'Moved to Trash';
  const edits = count === 1 ? null : `${String(count)} changes`;
  if (before.deleted) return joined('Restored from Trash', edits);
  if (before.path === newest.path) return joined('Edited', edits);
  const folder = folderOf(before.path);
  const move =
    folder === folderOf(newest.path)
      ? `Renamed from ${displayNoteName(baseNameOf(before.path))}`
      : `Moved from ${folder === '' ? 'the top level' : folder}`;
  const links =
    linked === 0
      ? null
      : `links updated in ${String(linked)} ${linked === 1 ? 'note' : 'notes'}`;
  return joined(move, edits, links);
}

function joined(...parts: readonly (string | null)[]): string {
  return parts.filter((part) => part !== null).join(', ');
}
