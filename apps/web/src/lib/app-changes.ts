/**
 * The rows of the page that lists what a connected app changed.
 *
 * An app often saves one note many times. The page shows those versions of one
 * day as one row, from the text before the first one to the text after the last
 * one, and one Undo goes back over all of them. A version of another writer
 * between two versions of the app starts a new row, so an undo never crosses
 * the work of a person.
 */
import type {
  AcceptedRevision,
  ConnectedAppChange,
} from '@tidynotebook/api-client';
import { dayReader } from './history-times.ts';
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

/**
 * The heads that an undo of this page made only to keep links, by file. Such a
 * head holds the same work as the version that it names.
 */
export type CarriedHeads = ReadonlyMap<
  string,
  { readonly head: string; readonly version: string }
>;

/** The changes that the page read, newest first, and the heads it carried. */
export type AppChangeList = {
  readonly changes: readonly ConnectedAppChange[];
  readonly carried: CarriedHeads;
  readonly nextCursor: string | null;
};

export type AppUndo =
  | {
      readonly kind: 'restore';
      readonly revisionId: string;
      readonly path: string;
    }
  | { readonly kind: 'trash' };

export type AppRunState = 'ready' | 'undone' | 'changed' | 'nothing';

type AppFile = ConnectedAppChange['file'];

function fileKey(change: { workspaceId: string; fileId: string }): string {
  return `${change.workspaceId}/${change.fileId}`;
}

/** The day of a change, as the page groups the rows. */
export function changeDays(
  timeZone?: string,
): (change: ConnectedAppChange) => string {
  const read = dayReader(timeZone);
  return ({ at }) => read(Date.parse(at));
}

/** Joins the versions of one file and one day that follow each other. */
export function appRuns(
  changes: readonly ConnectedAppChange[],
  timeZone?: string,
): readonly AppRun[] {
  const dayOf = changeDays(timeZone);
  const linked = new Map<string, number>();
  for (const { linkUpdate, changesetId } of changes)
    if (linkUpdate) linked.set(changesetId, (linked.get(changesetId) ?? 0) + 1);
  const byId = new Map(changes.map((change) => [change.revisionId, change]));
  const earlier = new Map<string, ConnectedAppChange>();
  const joined = new Set<string>();
  for (const change of changes) {
    const before = byId.get(change.before?.revisionId ?? '');
    if (before === undefined || dayOf(before) !== dayOf(change)) continue;
    earlier.set(change.revisionId, before);
    joined.add(before.revisionId);
  }
  return changes.flatMap((newest) => {
    if (joined.has(newest.revisionId)) return [];
    const run = [newest];
    let oldest = newest;
    for (;;) {
      const next = earlier.get(oldest.revisionId);
      if (next === undefined) break;
      run.push(next);
      oldest = next;
    }
    const own = run.filter((change) => !change.linkUpdate);
    if (own.length === 0) return [];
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

/** Whether the row can go on with changes that the page did not read yet. */
export function goesOn(run: AppRun, list: AppChangeList): boolean {
  const { before } = run.oldest;
  if (list.nextCursor === null || before?.sameApp !== true) return false;
  if (list.changes.some(({ revisionId }) => revisionId === before.revisionId))
    return false;
  return !dayIsRead(changeDays()(run.oldest), list);
}

/** A note that an app changes for years must not bring all of its versions. */
const mostForStates = 1000;

/**
 * Whether the list can tell the state of each row. A note that went back to a
 * version of an older page is undone, or somebody put it at another version.
 */
export function statesAreKnown(list: AppChangeList): boolean {
  if (list.nextCursor === null || list.changes.length >= mostForStates)
    return true;
  const runs = appRuns(list.changes);
  const states = runStates(runs, list.carried);
  const byNewest = new Map(runs.map((run) => [run.newest.revisionId, run]));
  function reachesOlderPage({ before }: ConnectedAppChange): boolean {
    if (before?.sameApp !== true) return false;
    const earlier = byNewest.get(before.revisionId);
    return earlier === undefined || reachesOlderPage(earlier.oldest);
  }
  return !runs.some(
    ({ newest, oldest }) =>
      (newest.file.restoredFrom !== null || newest.file.deleted) &&
      states.get(newest.revisionId) === 'changed' &&
      reachesOlderPage(oldest),
  );
}

/** Whether the page read each change of a day. */
export function dayIsRead(day: string, list: AppChangeList): boolean {
  const last = list.changes.at(-1);
  return (
    list.nextCursor === null || (last !== undefined && changeDays()(last) < day)
  );
}

/** Adds an older page. Its answer is newer, so its state of a file counts. */
export function withOlder(
  list: AppChangeList | null,
  page: Pick<AppChangeList, 'changes' | 'nextCursor'>,
): AppChangeList {
  if (list === null) return { ...page, carried: new Map() };
  const files = new Map(
    page.changes.map((change) => [fileKey(change), change.file]),
  );
  return {
    changes: [...withFiles(list.changes, files), ...page.changes],
    carried: list.carried,
    nextCursor: page.nextCursor,
  };
}

function withFiles(
  changes: readonly ConnectedAppChange[],
  files: ReadonlyMap<string, AppFile>,
): readonly ConnectedAppChange[] {
  return changes.map((change) => {
    const file = files.get(fileKey(change));
    return file === undefined ? change : { ...change, file };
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

/** The version whose work the file holds now, and nothing else. */
function heldVersion(
  key: string,
  { headRevisionId, restoredFrom }: AppFile,
  carried: CarriedHeads,
): string {
  const kept = carried.get(key);
  if (kept?.head === headRevisionId) return kept.version;
  return restoredFrom ?? headRevisionId;
}

/** Whether each row can be undone, by the newest version of the row. */
export function runStates(
  runs: readonly AppRun[],
  carried: CarriedHeads,
): ReadonlyMap<string, AppRunState> {
  const byNewest = new Map(runs.map((run) => [run.newest.revisionId, run]));
  const states = new Map<string, AppRunState>();
  function stateOf(run: AppRun): AppRunState {
    const undo = undoOf(run);
    if (undo === null) return 'nothing';
    const { file, path, deleted, revisionId } = run.newest;
    const held = heldVersion(fileKey(run.newest), file, carried);
    if (held === revisionId && file.path === path && file.deleted === deleted)
      return 'ready';
    if (undo.kind === 'trash') return file.deleted ? 'undone' : 'changed';
    if (held === undo.revisionId && !file.deleted) return 'undone';
    // The row of an earlier day is undone, so this later row is undone too.
    const earlier = byNewest.get(undo.revisionId);
    return earlier !== undefined && read(earlier) === 'undone'
      ? 'undone'
      : 'changed';
  }
  function read(run: AppRun): AppRunState {
    const known = states.get(run.newest.revisionId);
    if (known !== undefined) return known;
    const state = stateOf(run);
    states.set(run.newest.revisionId, state);
    return state;
  }
  runs.toReversed().forEach(read);
  return states;
}

/**
 * The list after an undo of one row.
 *
 * An undo of a move also writes the links of other notes back. Such a note
 * holds the same work as before, as long as the server wrote on top of the
 * version that the page knows. When it did not, somebody changed the note in
 * the meantime, and its row says so.
 */
export function afterUndo<List extends AppChangeList>(
  list: List,
  run: AppRun,
  accepted: readonly AcceptedRevision[],
): List {
  const undo = undoOf(run);
  const { workspaceId } = run.newest;
  const own = fileKey(run.newest);
  const files = new Map<string, AppFile>();
  const carried = new Map(list.carried);
  carried.delete(own);
  for (const revision of accepted) {
    const key = fileKey({ workspaceId, fileId: revision.fileId });
    files.set(key, {
      headRevisionId: revision.revisionId,
      path: revision.path,
      deleted: revision.deleted,
      restoredFrom:
        key === own && undo?.kind === 'restore' ? undo.revisionId : null,
    });
    if (key === own) continue;
    const known = list.changes.find((change) => fileKey(change) === key)?.file;
    if (known !== undefined && revision.parents.includes(known.headRevisionId))
      carried.set(key, {
        head: revision.revisionId,
        version: heldVersion(key, known, list.carried),
      });
    else carried.delete(key);
  }
  return { ...list, changes: withFiles(list.changes, files), carried };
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
