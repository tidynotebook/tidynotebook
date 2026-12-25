/**
 * The folders of a workspace that apps can only read.
 *
 * A person marks a folder, and the mark holds for every file in it and in the
 * folders below it. A connected app and an API key then cannot change, move,
 * delete, restore or publish these files. The server still corrects the links
 * in them when another note moves.
 *
 * A folder is no stored object, so a mark holds a path, and a rename of the
 * folder arrives as moves of its notes, in one or more changesets. The mark
 * follows them: a new folder gets its mark in the transaction of its first
 * notes, so no note is without a mark between two changesets.
 */
import { actsAsApp, type Actor } from '../identity/actor.ts';
import { fail, ok, type Result } from './model.ts';
import { isBelowFolder } from './path.ts';
import type { HeadState } from './ports.ts';

/**
 * The most marks that people can set in one workspace. A mark that followed a
 * note does not count, so a move never uses up the marks of a person.
 */
export const maxReadOnlyFolders = 100;

export type ReadOnlyFolder = {
  readonly path: string;
  /**
   * The marked folder that a note left when this mark followed it, or `null`
   * when a person set the mark or renamed the folder.
   */
  readonly movedFrom: string | null;
};

/** One file with every path that a change reads or gives it. */
export type FilePaths = {
  readonly fileId: string;
  readonly paths: readonly string[];
};

/** The reads and writes that the marks need inside a transaction. */
export type ReadOnlyFolderRepository = {
  /** The marks of this workspace, sorted by path. */
  readOnlyFolders(): Promise<readonly ReadOnlyFolder[]>;
  addReadOnlyFolder(folder: ReadOnlyFolder): Promise<void>;
  removeReadOnlyFolder(path: string): Promise<void>;
  filesBelow(folders: readonly string[]): Promise<FolderFiles>;
};

/** How many files each folder holds, with the files in Trash and without. */
export type FolderFiles = ReadonlyMap<
  string,
  { readonly live: number; readonly all: number }
>;

function isBelow(folder: string, path: string): boolean {
  return isBelowFolder(folder.split('/'), path.split('/'));
}

/**
 * The files that this actor cannot change, because a marked folder holds one
 * of their paths. It is always empty for a person and for the server.
 *
 * A change in more than one transaction asks for all of its files before the
 * first one, so it does not stop in the middle.
 */
export function readOnlyFor(
  actor: Actor,
  marks: readonly ReadOnlyFolder[],
  files: readonly FilePaths[],
): readonly string[] {
  if (marks.length === 0 || !actsAsApp(actor)) return [];
  return files
    .filter(({ paths }) =>
      paths.some((path) => marks.some((mark) => isBelow(mark.path, path))),
    )
    .map(({ fileId }) => fileId);
}

/** Whether this actor cannot open a folder to readers without an account. */
export function readOnlyFolderIn(
  actor: Actor,
  marks: readonly ReadOnlyFolder[],
  folder: string,
): boolean {
  return (
    actsAsApp(actor) &&
    marks.some(
      ({ path }) =>
        path === folder || isBelow(path, folder) || isBelow(folder, path),
    )
  );
}

/** The new state of one file, as far as the marks need it. */
type NewState = {
  readonly fileId: string;
  readonly path: string;
  readonly deleted: boolean;
};

/** The files of a changeset, with their present path and each new path. */
export function changedPaths(
  heads: ReadonlyMap<string, HeadState>,
  revisions: readonly NewState[],
): readonly FilePaths[] {
  const paths = new Map<string, string[]>();
  for (const { fileId, path } of revisions) {
    const head = heads.get(fileId);
    const known = paths.get(fileId) ?? (head === undefined ? [] : [head.path]);
    paths.set(fileId, [...known, path]);
  }
  return [...paths].map(([fileId, all]) => ({ fileId, paths: all }));
}

/** The notes that leave one marked folder, and where they go. */
type Departure = {
  readonly from: string;
  /** Each folder that took the place of the marked one in a new path. */
  readonly to: ReadonlySet<string>;
  /**
   * Whether the move can be something else than a new name of the folder: a
   * note went to another place, or only one sub-folder left. The old mark then
   * stays, because two marks are safer than none.
   */
  readonly unclear: boolean;
};

function departures(
  marks: readonly ReadOnlyFolder[],
  heads: ReadonlyMap<string, HeadState>,
  revisions: readonly NewState[],
): readonly Departure[] {
  const tips = new Map(revisions.map((tip) => [tip.fileId, tip]));
  return marks.flatMap(({ path: from }) => {
    const to = new Set<string>();
    let left = 0;
    let scattered = false;
    const parts = new Set<string>();
    for (const [fileId, { path, deleted }] of tips) {
      const old = heads.get(fileId)?.path;
      if (old === undefined || !isBelow(from, old)) continue;
      if (deleted || isBelow(from, path)) continue;
      left += 1;
      const tail = old.slice(from.length);
      const folder = path.endsWith(tail) ? path.slice(0, -tail.length) : '';
      if (folder === '') scattered = true;
      else to.add(folder);
      parts.add(tail.slice(0, tail.indexOf('/', 1) + 1));
    }
    const oneSubfolder = parts.size === 1 && !parts.has('');
    return left === 0 ? [] : [{ from, to, unclear: scattered || oneSubfolder }];
  });
}

/** The files of the folders after the change, from the ones before it. */
function filesAfter(
  before: FolderFiles,
  heads: ReadonlyMap<string, HeadState>,
  revisions: readonly NewState[],
): FolderFiles {
  const tips = [...new Map(revisions.map((tip) => [tip.fileId, tip])).values()];
  return new Map(
    [...before].map(([folder, { live, all }]) => {
      const holds = (file: Omit<NewState, 'fileId'> | undefined) =>
        file !== undefined && isBelow(folder, file.path);
      const isLive = (file: Omit<NewState, 'fileId'> | undefined) =>
        holds(file) && file?.deleted === false;
      let [liveAfter, allAfter] = [live, all];
      for (const tip of tips) {
        const head = heads.get(tip.fileId);
        allAfter += Number(holds(tip)) - Number(holds(head));
        liveAfter += Number(isLive(tip)) - Number(isLive(head));
      }
      return [folder, { live: liveAfter, all: allAfter }];
    }),
  );
}

/**
 * Refuses the change of an app in a marked folder, and prepares the marks that
 * follow a renamed folder.
 *
 * It runs before the files are written, because a folder is new only when it
 * held no file before. The caller runs `follow` after the write, in the same
 * transaction.
 */
export async function guardReadOnlyFolders(
  tx: ReadOnlyFolderRepository,
  actor: Actor,
  heads: ReadonlyMap<string, HeadState>,
  revisions: readonly NewState[],
): Promise<Result<{ readonly follow: () => Promise<void> }>> {
  const marks = await tx.readOnlyFolders();
  const refused = readOnlyFor(actor, marks, changedPaths(heads, revisions));
  if (refused.length > 0) return fail('read_only_folder', refused);
  const leaving = departures(marks, heads, revisions);
  if (leaving.length === 0) return ok({ follow: () => Promise.resolve() });
  const before = await tx.filesBelow([
    ...new Set(leaving.flatMap(({ from, to }) => [from, ...to])),
  ]);
  const after = filesAfter(before, heads, revisions);
  return ok({ follow: () => followFolders(tx, marks, leaving, before, after) });
}

async function followFolders(
  tx: ReadOnlyFolderRepository,
  marks: readonly ReadOnlyFolder[],
  leaving: readonly Departure[],
  before: FolderFiles,
  after: FolderFiles,
): Promise<void> {
  const origins = new Map(marks.map((mark) => [mark.path, mark.movedFrom]));
  for (const { from, to } of leaving)
    for (const folder of to) {
      if (origins.has(folder) || before.get(folder)?.live !== 0) continue;
      const movedFrom = origins.get(from) ?? from;
      origins.set(folder, movedFrom);
      await tx.addReadOnlyFolder({ path: folder, movedFrom });
    }
  for (const departure of leaving) {
    const { from, to } = departure;
    if (after.get(from)?.all !== 0) continue;
    // No person set a mark that followed a note, so it goes with the last file.
    const followed = origins.get(from) !== null;
    const [folder = ''] = to;
    const renamed =
      !departure.unclear &&
      to.size === 1 &&
      origins.get(folder) === from &&
      (after.get(folder)?.live ?? 0) > 1;
    if (followed || renamed) await dropMark(tx, from);
  }
}

/**
 * Removes a mark. The marks that followed it stay, and from then on they are
 * as if a person set them.
 */
export async function dropMark(
  tx: ReadOnlyFolderRepository,
  path: string,
): Promise<void> {
  await tx.removeReadOnlyFolder(path);
  for (const mark of await tx.readOnlyFolders()) {
    if (mark.movedFrom !== path) continue;
    await tx.removeReadOnlyFolder(mark.path);
    await tx.addReadOnlyFolder({ path: mark.path, movedFrom: null });
  }
}
