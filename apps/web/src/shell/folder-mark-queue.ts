/**
 * Takes the marks of moved folders to their new names, one after the other.
 *
 * The server cannot tell that a folder has a new name, so this device sends the
 * names. It waits until the server has the notes of the moved folders. Then it
 * follows each mark through all the moves together, so a folder that got its old
 * name back changes nothing. The result is kept before the first request, so a
 * request whose answer was lost goes again and changes nothing more.
 */
import type { ReadOnlyFolder } from '@tidynotebook/api-client';
import type { SettingsAnswer } from '../lib/member-settings.ts';
import { markMoves, type FolderMove } from '../lib/read-only-folders.ts';
import { noFolderMoves, type KeptFolderMoves } from './folder-moves-kept.ts';

const firstWaitMs = 30_000;
const longestWaitMs = 15 * 60_000;

type Answer = SettingsAnswer<readonly ReadOnlyFolder[]>;

export type FolderMarkDevice = {
  readonly load: () => KeptFolderMoves;
  readonly keep: (kept: KeptFolderMoves) => void;
  /** Whether no change of a note in these folders waits on this device. */
  readonly uploaded: (folders: readonly string[]) => Promise<boolean>;
  readonly read: () => Promise<Answer>;
  readonly move: (move: FolderMove) => Promise<Answer>;
  /** Runs one queue at a time over all tabs, where the browser can. */
  readonly alone: (work: () => Promise<void>) => Promise<void>;
  /** Shows the mark that the server refused, or `null` for none. */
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
  let waiting: Step = 'done';
  let waits = 0;
  let running = false;
  let again = false;
  let closed = false;
  let timer: ReturnType<typeof setTimeout> | undefined;

  function fail(next: FolderMove | null): void {
    failed = next;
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
    const answer = await device.move(mark);
    if (answer.kind === 'stored') return dropFirst();
    if (!refusedForGood(answer.status)) return stopOrWait(answer.status);
    const list = await device.read();
    if (list.kind === 'refused') return stopOrWait(list.status);
    if (list.settings.some(({ path }) => path === mark.to)) return dropFirst();
    fail(mark);
    return 'done';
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
      return 'upload';
    const list = await device.read();
    if (list.kind === 'refused') return stopOrWait(list.status);
    device.keep({
      // The person can move another folder while the server answers.
      moves: device.load().moves.slice(moves.length),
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
