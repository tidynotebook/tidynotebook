/** What the queue does with a note whose name another note already has. */
import { maxSegmentBytes, type RevisionInput } from '@tidynotebook/core';
import { isDue, type PassFailures } from './failed-tries.ts';
import type { HeldPath, LocalStore, QueueEntry } from './local-port.ts';
import type {
  DayNotes,
  Problem,
  PullChanges,
  PushOutcome,
  SyncContext,
} from './queue.ts';

/** How many names one pass tries for one note. */
const mostNames = 5;

/**
 * How long a new note stays, also when it is empty. Its editor can still open,
 * and no lock tells of it before that.
 */
const newNoteMs = 60_000;

/** How long the queue waits for the code that knows the notes of a day. */
const loadLimitMs = 3_000;

/** Each format of a day has a year, of two digits or more. */
const canNameDay = (path: string): boolean => /\d\d/u.test(path);

/**
 * How often a new note waits for a name that this device frees. The save that
 * frees it can stay in the queue for ever.
 */
const mostWaits = 2;

/** The name that the app gives a new note. */
const defaultName = 'New note';

const sizeOf = (text: string): number => new TextEncoder().encode(text).length;

/** The start of a name that leaves room for `end` in one segment of a path. */
function shortened(name: string, end: string): string {
  let start = name;
  while (sizeOf(start + end) > maxSegmentBytes)
    start = start.replace(/.$/su, '').trimEnd();
  return start;
}

/**
 * The first free path of the form `Plan 2.md`. `taken` holds every path that
 * the server holds or may hold. Two paths that differ only in case are one
 * name.
 *
 * Only a number that the app wrote counts on: the one of the default name, and
 * the one of a path in `tried`. In `Chapter 12` the number is a word of the
 * person, and `Chapter 13` would name another chapter. The number after the
 * name of a day is one of the app too.
 */
export function numberedPath(
  path: string,
  taken: readonly string[],
  tried: readonly string[] = [],
  isDayPath: (path: string) => boolean = () => false,
): string {
  const held = new Set(taken.map((candidate) => candidate.toLowerCase()));
  const suffix = path.endsWith('.md') ? '.md' : '';
  const nameStart = path.lastIndexOf('/') + 1;
  const folder = path.slice(0, nameStart);
  const name = path.slice(nameStart, path.length - suffix.length);
  const [, base, digits] = /^(.*\S) (\d{1,2})$/u.exec(name) ?? [];
  const basePath = `${folder}${base ?? ''}${suffix}`;
  const isCounted =
    base !== undefined &&
    Number(digits) > 1 &&
    (base === defaultName || tried.includes(basePath) || isDayPath(basePath));
  const stem = isCounted ? base : name;
  for (let number = isCounted ? Number(digits) + 1 : 2; ; number += 1) {
    const end = ` ${String(number)}${suffix}`;
    const candidate = `${folder}${shortened(stem, end)}${end}`;
    if (!held.has(candidate.toLowerCase())) return candidate;
  }
}

/** The queue of one workspace, with what a change of a name needs. */
export type NamingQueue = {
  readonly local: LocalStore;
  readonly accountId: string;
  readonly workspaceId: string;
  readonly ctx: SyncContext;
  readonly failures: Pick<PassFailures, 'names'>;
  readonly pull: PullChanges;
};

/**
 * The notes of a refused request that can take another name: a new note, and
 * one that comes back from Trash. The server holds both at no path.
 */
function renamable(
  { failures }: NamingQueue,
  saves: readonly QueueEntry[],
  problem: Problem,
): ReadonlyMap<string, string> {
  const paths = new Map<string, string>();
  for (const { input } of saves)
    for (const { fileId, content, path, restoredFrom } of input.revisions)
      if (
        content.kind === 'markdown' &&
        problem.fileIds.includes(fileId) &&
        (paths.has(fileId) ||
          restoredFrom !== null ||
          (input.expectedHeads[fileId] ?? null) === null)
      )
        paths.set(fileId, path);
  for (const fileId of paths.keys())
    if ((failures.names.get(fileId)?.length ?? 0) >= mostNames)
      paths.delete(fileId);
  return paths;
}

/** What the app knows about the notes of a day, or `null` after the limit. */
async function loadDayNotes(ctx: SyncContext): Promise<DayNotes | null> {
  if (ctx.dayNotes === undefined) return null;
  const loaded = new AbortController();
  const signal = AbortSignal.any([ctx.signal, loaded.signal]);
  try {
    return await Promise.race([
      ctx.dayNotes(),
      ctx.sleep(loadLimitMs, signal).then(() => null),
    ]);
  } catch {
    return null;
  } finally {
    loaded.abort();
  }
}

const isNew = (ctx: SyncContext, { clientTime }: RevisionInput): boolean =>
  !((ctx.clock ?? Date.now)() - Date.parse(clientTime) >= newNoteMs);

/**
 * Whether this device gives each other note at the refused `path` another name
 * or moves it to Trash, so that `note` can have the name after those saves.
 */
function isNameLeft(
  ctx: SyncContext,
  note: RevisionInput,
  path: string,
  held: readonly HeldPath[],
  waiting: readonly RevisionInput[],
): boolean {
  if (note.path !== path) return false;
  const holders = held.filter(
    (other) => other.path === path && other.fileId !== note.fileId,
  );
  const isLeaving = ({ fileId }: HeldPath): boolean => {
    const next = waiting.findLast((revision) => revision.fileId === fileId);
    if (next !== undefined) return next.deleted || next.path !== path;
    // An open editor queues the save of a new name after some seconds.
    return (
      isNew(ctx, note) &&
      held.some((other) => other.fileId === fileId && other.path !== path)
    );
  };
  return holders.length > 0 && holders.every(isLeaving);
}

/**
 * Lets the save of a new note wait. It goes again when the server accepts
 * another save, or after a time. Answers `false` after the last wait. Only a
 * wait whose time passed counts.
 */
async function waitForName(
  { local, accountId, ctx }: NamingQueue,
  { failed, input }: QueueEntry,
): Promise<boolean> {
  const now = (ctx.clock ?? Date.now)();
  // Another accepted save lets it go again before its time.
  if (failed !== undefined && !isDue(failed, now)) return true;
  const count = (failed?.count ?? 0) + 1;
  if (count > mostWaits) return false;
  await local.noteFailedTry(accountId, input.mutationId, {
    ...failed,
    count,
    at: new Date(now).toISOString(),
    unproved: true,
  });
  return true;
}

/** Removes a second note of a day that holds only what the app wrote. */
async function dropEmptyDay(
  { local, accountId, workspaceId, ctx }: NamingQueue,
  note: RevisionInput,
  dayNotes: DayNotes,
): Promise<boolean> {
  if (isNew(ctx, note)) return false;
  const { fileId, path, clientTime } = note;
  const madeText = await dayNotes.firstText(path, clientTime);
  let isDropped = false;
  await dayNotes.whileUnused(fileId, async () => {
    isDropped = await local.dropUnsentNote(accountId, workspaceId, {
      fileId,
      path,
      madeText,
    });
  });
  return isDropped;
}

/**
 * Gives each new or restored note that the server refused for its name a free
 * name.
 *
 * A device chooses the name of a new note from the notes that it knows, so a
 * device that did not sync yet, or two devices with no connection, can choose
 * the same name. The person did nothing wrong and must do nothing. The server
 * refused the request as a whole and holds nothing of the note, so its saves
 * take the name in place, and no version of a rename follows them.
 *
 * `changed` means that the saves can go again. `held` means that this device
 * gave the other note another name or moved it to Trash, so the name is free
 * after that save. `refused` means that the person must choose a name.
 */
export async function giveFreeNames(
  queue: NamingQueue,
  saves: readonly QueueEntry[],
  problem: Problem,
): Promise<Exclude<PushOutcome, 'done'> | 'changed' | 'refused'> {
  const { local, accountId, workspaceId, ctx, failures, pull } = queue;
  if (problem.code !== 'path_conflict') return 'refused';
  const refused = renamable(queue, saves, problem);
  const [first] = saves;
  if (refused.size === 0 || first === undefined) return 'refused';
  const pulled = await pull();
  if (pulled !== 'done' && pulled !== 'held') return pulled;
  const files = new Set(
    saves.flatMap(({ input }) => input.revisions.map(({ fileId }) => fileId)),
  );
  const held = await local.listHeldPaths(accountId, workspaceId);
  const waiting = (await local.pending(accountId, workspaceId))
    .filter(({ state }) => state !== 'conflict')
    .flatMap(({ input }) => input.revisions);
  // A note without them still gets a free name, only without a message.
  const dayNotes = [...refused.values()].some(canNameDay)
    ? await loadDayNotes(ctx)
    : null;
  const given: string[] = [];
  let isRenamed = false;
  for (const [fileId, path] of refused) {
    // The server names every note of the request and not the one that it
    // refused, so the names that this device knows now must show it.
    const holder = held.find(
      (other) => other.path === path && !files.has(other.fileId),
    );
    if (files.size > 1 && holder === undefined) continue;
    const last = waiting.findLast((revision) => revision.fileId === fileId);
    if (last === undefined) continue;
    if (isNameLeft(ctx, last, path, held, waiting)) {
      if (files.size > 1) continue;
      if (await waitForName(queue, first)) return 'held';
    }
    const isSecondOfDay =
      holder?.path === last.path && dayNotes?.isDayPath(last.path) === true;
    if (isSecondOfDay && (await dropEmptyDay(queue, last, dayNotes))) {
      isRenamed = true;
      continue;
    }
    const tried = [...(failures.names.get(fileId) ?? []), path];
    failures.names.set(fileId, tried);
    // The person can have chosen another name since the refused save.
    const toPath = tried.includes(last.path)
      ? numberedPath(
          last.path,
          [...held.map((other) => other.path), ...tried, ...given],
          tried,
          dayNotes?.isDayPath,
        )
      : last.path;
    if (await local.renameUnsentNote(accountId, workspaceId, fileId, toPath)) {
      given.push(toPath);
      isRenamed = true;
      if (isSecondOfDay)
        ctx.announce({ kind: 'second-day-note', fileId, path: last.path });
    }
  }
  if (!isRenamed) return 'refused';
  // The refused request is not stored, so its first save is free again.
  await local.reparentQueueEntry(accountId, first.input.mutationId, {});
  return 'changed';
}
