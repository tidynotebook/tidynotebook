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
 *
 * The server cannot tell a rename from notes that a person moves to another
 * folder, so the old folder keeps its mark, and each folder that held no note
 * before gets one. Only a person removes a mark that a person set.
 */
import { actsAsApp, type Actor } from '../identity/actor.ts';
import { fail, ok, type AppAccessChange, type Result } from './model.ts';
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
   * when a person set the mark or removed the one that it followed.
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
  addReadOnlyFolders(folders: readonly ReadOnlyFolder[]): Promise<void>;
  removeReadOnlyFolders(paths: readonly string[]): Promise<void>;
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

/** The new path of a note that leaves a marked folder. */
type NewPlace = {
  readonly fileId: string;
  readonly path: string;
  /** The folders that can take the mark, the highest one first. */
  readonly folders: readonly string[];
};

/**
 * A marked folder that notes leave, and where they go. A note that is in Trash
 * after the change is not one of these notes, because no folder shows it.
 */
type Departure = {
  readonly from: ReadOnlyFolder;
  readonly to: readonly NewPlace[];
};

/**
 * The folders of a new path that can be the new name of a folder that held the
 * note, the highest one first.
 *
 * The last folders that have the same names in both paths moved with the note.
 * The folder above them has the new name, and the next notes of a rename arrive
 * there. The name of the marked folder is not one of the same names.
 */
function newNames(
  marked: string,
  oldPath: string,
  newPath: string,
): readonly string[] {
  const below = oldPath.split('/').slice(marked.split('/').length, -1);
  const folders = newPath.split('/').slice(0, -1);
  let same = 0;
  while (same < below.length && below.at(-1 - same) === folders.at(-1 - same))
    same += 1;
  const first = Math.max(folders.length - same, 1);
  return folders
    .map((_, index) => folders.slice(0, index + 1).join('/'))
    .slice(first - 1);
}

function departures(
  marks: readonly ReadOnlyFolder[],
  heads: ReadonlyMap<string, HeadState>,
  revisions: readonly NewState[],
): readonly Departure[] {
  const tips = new Map(revisions.map((tip) => [tip.fileId, tip]));
  return marks.flatMap((from) => {
    const to: NewPlace[] = [];
    let left = false;
    for (const [fileId, { path, deleted }] of tips) {
      const old = heads.get(fileId)?.path;
      if (old === undefined || !isBelow(from.path, old)) continue;
      if (isBelow(from.path, path)) continue;
      left = true;
      if (deleted) continue;
      to.push({ fileId, path, folders: newNames(from.path, old, path) });
    }
    return left ? [{ from, to }] : [];
  });
}

/** How many files a folder gets from a change. It is negative when files leave. */
function filesGained(
  folder: string,
  heads: ReadonlyMap<string, HeadState>,
  revisions: readonly NewState[],
): number {
  const tips = new Map(revisions.map((tip) => [tip.fileId, tip]));
  const holds = (path: string | undefined) =>
    Number(path !== undefined && isBelow(folder, path));
  return [...tips].reduce(
    (sum, [fileId, { path }]) =>
      sum + holds(path) - holds(heads.get(fileId)?.path),
    0,
  );
}

/** Joins what two parts of one answer changed for the apps. */
export function joinedAppAccess(
  one: AppAccessChange | undefined,
  other: AppAccessChange | undefined,
): AppAccessChange | undefined {
  if (one === undefined || other === undefined) return one ?? other;
  return {
    openedFileIds: [...new Set([...one.openedFileIds, ...other.openedFileIds])],
    markedFolders: [...new Set([...one.markedFolders, ...other.markedFolders])],
  };
}

type FolderGuard = {
  /** Moves the marks. It runs after the write, in the same transaction. */
  readonly follow: () => Promise<void>;
  readonly appAccess?: AppAccessChange | undefined;
};

/**
 * Refuses the change of an app in a marked folder, and prepares the marks that
 * follow the notes of a renamed folder.
 *
 * It runs before the files are written, because a folder is new only when it
 * held no file before.
 */
export async function guardReadOnlyFolders(
  tx: ReadOnlyFolderRepository,
  actor: Actor,
  heads: ReadonlyMap<string, HeadState>,
  revisions: readonly NewState[],
): Promise<Result<FolderGuard>> {
  const marks = await tx.readOnlyFolders();
  const refused = readOnlyFor(actor, marks, changedPaths(heads, revisions));
  if (refused.length > 0) return fail('read_only_folder', refused);
  const leaving = departures(marks, heads, revisions);
  if (leaving.length === 0) return ok({ follow: () => Promise.resolve() });

  const held = new Set(marks.map(({ path }) => path));
  const followed = leaving.filter(({ from }) => from.movedFrom !== null);
  const before = await tx.filesBelow([
    ...new Set([
      ...leaving
        .flatMap(({ to }) => to)
        .flatMap(({ folders }) => {
          const marked = folders.findIndex((path) => held.has(path));
          return marked < 0 ? folders : folders.slice(0, marked);
        }),
      ...followed.map(({ from }) => from.path),
    ]),
  ]);

  const added: ReadOnlyFolder[] = [];
  for (const { from, to } of leaving) {
    const origin = from.movedFrom ?? from.path;
    for (const { path, folders } of to) {
      if (held.has(origin) && isBelow(origin, path)) continue;
      const taken = folders.find(
        (folder) => held.has(folder) || before.get(folder)?.live === 0,
      );
      if (taken === undefined || held.has(taken)) continue;
      held.add(taken);
      added.push({ path: taken, movedFrom: origin });
    }
  }
  const openedFileIds = [
    ...new Set(
      leaving
        .flatMap(({ to }) => to)
        .filter(({ path }) => ![...held].some((mark) => isBelow(mark, path)))
        .map(({ fileId }) => fileId),
    ),
  ];
  // No person set a mark that followed a note, so it goes with the last file.
  const emptied = followed
    .map(({ from }) => from.path)
    .filter(
      (path) =>
        (before.get(path)?.all ?? 0) + filesGained(path, heads, revisions) ===
        0,
    );
  return ok({
    follow: async () => {
      await tx.addReadOnlyFolders(added);
      await tx.removeReadOnlyFolders(emptied);
    },
    appAccess:
      openedFileIds.length + added.length === 0
        ? undefined
        : { openedFileIds, markedFolders: added.map(({ path }) => path) },
  });
}

/**
 * Marks a folder for a person. A mark that followed a note becomes a mark of
 * the person, so it stays when the last file leaves.
 */
export async function setMark(
  tx: ReadOnlyFolderRepository,
  path: string,
): Promise<Result<void>> {
  const marks = await tx.readOnlyFolders();
  const present = marks.find((mark) => mark.path === path);
  if (present?.movedFrom === null) return ok(undefined);
  const set = marks.filter(({ movedFrom }) => movedFrom === null);
  if (set.length >= maxReadOnlyFolders) return fail('read_only_folder_limit');
  if (present !== undefined) await tx.removeReadOnlyFolders([path]);
  await tx.addReadOnlyFolders([{ path, movedFrom: null }]);
  return ok(undefined);
}

/**
 * Takes a mark to the new name of its folder, with the marks that followed it.
 *
 * The old mark stays when its folder still holds a file, also in Trash. A
 * refusal comes before the first write, because the transaction of a refused
 * use case still commits.
 */
export async function moveMark(
  tx: ReadOnlyFolderRepository,
  from: string,
  to: string,
): Promise<Result<void>> {
  const marks = await tx.readOnlyFolders();
  if (from === to || !marks.some(({ path }) => path === from))
    return ok(undefined);
  if ((await tx.filesBelow([from])).get(from)?.all !== 0)
    return setMark(tx, to);
  const byPerson = marks.filter(({ movedFrom }) => movedFrom === null);
  const left = byPerson.filter(({ path }) => path !== from && path !== to);
  const count = left.length + 1;
  if (count > maxReadOnlyFolders && count > byPerson.length)
    return fail('read_only_folder_limit');
  const followers = marks
    .filter(({ path, movedFrom }) => movedFrom === from && path !== to)
    .map(({ path }) => ({ path, movedFrom: to }));
  await tx.removeReadOnlyFolders([
    from,
    to,
    ...followers.map(({ path }) => path),
  ]);
  await tx.addReadOnlyFolders([{ path: to, movedFrom: null }, ...followers]);
  return ok(undefined);
}

/**
 * Removes a mark. The marks that followed it stay, and from then on they are
 * as if a person set them.
 */
export async function dropMark(
  tx: ReadOnlyFolderRepository,
  path: string,
): Promise<void> {
  const followers = (await tx.readOnlyFolders())
    .filter(({ movedFrom }) => movedFrom === path)
    .map((mark) => ({ path: mark.path, movedFrom: null }));
  await tx.removeReadOnlyFolders([path, ...followers.map((mark) => mark.path)]);
  await tx.addReadOnlyFolders(followers);
}
