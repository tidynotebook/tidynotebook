/**
 * Takes the marks of moved folders to their new names, one after the other.
 *
 * The server cannot tell that a folder has a new name, so this device sends the
 * names. The new names get their marks at once. The old names lose theirs when
 * the server has the notes of the moved folders. Each mark then follows all the
 * moves together, so a folder that got its old name back changes nothing. The
 * result is kept before the first request, so a request whose answer was lost
 * goes again and changes nothing more.
 */
import type { ReadOnlyFolder } from '@tidynotebook/api-client';
import { isInsideFolder } from '../lib/folder-selection.ts';
import type { SettingsAnswer } from '../lib/member-settings.ts';
import {
  isReadOnly,
  markMoves,
  newNamesToMark,
  type FolderMove,
} from '../lib/read-only-folders.ts';
import { noFolderMoves, type KeptFolderMoves } from './folder-moves-kept.ts';

const firstWaitMs = 30_000;
const longestWaitMs = 15 * 60_000;

type Answer = SettingsAnswer<readonly ReadOnlyFolder[]>;

export type FolderMarkDevice = {
  readonly load: () => KeptFolderMoves;
  readonly keep: (kept: KeptFolderMoves) => void;
  /** Whether no change of a note in these folders waits on this device. */
  readonly uploaded: (folders: readonly string[]) => Promise<boolean>;
  /** Whether this device shows a folder with this path. */
  readonly holds: (folder: string) => boolean;
  readonly read: () => Promise<Answer>;
  /** Marks a folder, and takes the mark from `movedFrom` if it has no file. */
  readonly mark: (path: string, movedFrom: string | null) => Promise<Answer>;
  /** Runs one queue at a time over all tabs, where the browser can. */
  readonly alone: (work: () => Promise<void>) => Promise<void>;
  /** Shows the folder that has no mark under its new name, or `null`. */
  readonly showFailed: (failed: FolderMove | null) => void;
};

/** `upload` waits for a note, and `server` for an answer. */
type Step = 'next' | 'done' | 'upload' | 'server';

/** The person cannot set marks, or the server is too old to have them. */
const hasNoMarks = (status: number): boolean =>
  status === 403 || status === 404;

const refusedForGood = (status: number): boolean =>
  status === 400 || status === 409 || status === 422;

export function createFolderMarkQueue(device: FolderMarkDevice) {
  let failed: FolderMove | null = null;
  /** The old name had no mark any more, so only the new name can get one. */
  let lost = false;
  /** The number of kept moves whose new names have their marks. */
  let named = 0;
  let waiting: Step = 'done';
  let waits = 0;
  let running = false;
  let again = false;
  let closed = false;
  let timer: ReturnType<typeof setTimeout> | undefined;

  function fail(next: FolderMove | null, isLost = false): void {
    failed = next;
    lost = isLost;
    device.showFailed(next);
  }
  function dropFirst(): Step {
    const kept = device.load();
    device.keep({ ...kept, marks: kept.marks.slice(1) });
    return 'next';
  }
  function stopOrWait(status: number): Step {
    if (!hasNoMarks(status)) return 'server';
    device.keep(noFolderMoves);
    return 'done';
  }

  async function send(mark: FolderMove): Promise<Step> {
    const { from, to } = mark;
    if (from === to && !device.holds(to)) return dropFirst();
    // A new folder with the old name shows its mark, so it keeps it, also when
    // it moved in the meantime.
    const isInUse =
      device.holds(from) ||
      device.load().moves.some((move) => isInsideFolder(from, move.from));
    const answer = await device.mark(to, isInUse ? null : from);
    const refused = answer.kind === 'refused';
    if (refused && !refusedForGood(answer.status))
      return stopOrWait(answer.status);
    const list = refused ? await device.read() : answer;
    if (list.kind === 'refused') return stopOrWait(list.status);
    // The person signed out in the meantime, and the sign-out removed the queue.
    if (device.load().marks.length === 0) return 'done';
    if (isReadOnly(list.settings, to)) return dropFirst();
    fail(mark, !refused);
    return 'done';
  }

  /** Marks the new names. A failure waits, because the notes go up first. */
  async function nameFolders(moves: readonly FolderMove[]): Promise<Step> {
    const list = await device.read();
    if (list.kind === 'refused')
      return hasNoMarks(list.status) ? stopOrWait(list.status) : 'upload';
    for (const name of newNamesToMark(list.settings, moves)) {
      if (device.load().moves.length === 0) return 'done';
      if (!device.holds(name)) continue;
      const answer = await device.mark(name, null);
      // The limit can refuse a new mark here and still permit the move later.
      if (answer.kind === 'refused' && !refusedForGood(answer.status))
        return hasNoMarks(answer.status) ? stopOrWait(answer.status) : 'upload';
    }
    named = moves.length;
    return 'upload';
  }

  async function step(): Promise<Step> {
    const { moves, marks } = device.load();
    const [first] = marks;
    if (failed !== null) {
      if (first?.from === failed.from && first.to === failed.to) return 'done';
      fail(null);
    }
    if (first !== undefined) return send(first);
    if (moves.length === 0) return 'done';
    if (!(await device.uploaded(moves.flatMap(({ from, to }) => [from, to]))))
      return named === moves.length ? 'upload' : nameFolders(moves);
    const list = await device.read();
    if (list.kind === 'refused') return stopOrWait(list.status);
    // The person can sign out or move another folder while the server answers.
    const now = device.load().moves;
    if (now.length < moves.length) return 'done';
    named = 0;
    device.keep({
      moves: now.slice(moves.length),
      marks: markMoves(list.settings, moves),
    });
    return 'next';
  }

  async function sync(): Promise<void> {
    if (closed) return;
    if (running) {
      again = true;
      return;
    }
    running = true;
    clearTimeout(timer);
    await device
      .alone(async () => {
        do {
          again = false;
          waiting = await step();
        } while (!closed && (waiting === 'next' || again));
      })
      .catch(() => {
        waiting = 'server';
      });
    running = false;
    if (closed || waiting === 'done') {
      waits = 0;
      return;
    }
    const wait = Math.min(firstWaitMs * 2 ** waits, longestWaitMs);
    waits += 1;
    timer = setTimeout(() => void sync(), wait);
  }

  /** Runs now: a move was added, or the connection came back. */
  function start(): void {
    waits = 0;
    void sync();
  }

  return {
    start,
    /** The server took notes, which cannot help while it does not answer. */
    notesUploaded(): void {
      if (running || waiting === 'upload') start();
    },
    retry(): void {
      const kept = device.load();
      if (failed !== null && lost && kept.marks.length > 0)
        device.keep({
          ...kept,
          marks: [{ from: failed.to, to: failed.to }, ...kept.marks.slice(1)],
        });
      fail(null);
      start();
    },
    /** Leaves the refused mark at its old name. */
    skip(): void {
      fail(null);
      dropFirst();
      start();
    },
    close(): void {
      closed = true;
      clearTimeout(timer);
    },
  };
}

export type FolderMarkQueue = ReturnType<typeof createFolderMarkQueue>;
