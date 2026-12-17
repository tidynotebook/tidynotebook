/**
 * When a row of the note tree says Local.
 *
 * Each save of a note is on this device for a moment before the server has
 * it. A badge that followed that moment appeared on every save, cut the name
 * of the row, and took the eye from the note to the sidebar. The row says
 * Local only when the work waits for a reason: sync cannot send it, or it
 * waited past the same grace period and cap as the footer line "Waiting to
 * upload". Once a row says Local, it keeps saying so until the server has
 * the note.
 *
 * This decides only what the row shows. The sign-out warning and the
 * persistence notice read the local facts of the note at once.
 */
import { syncWaitCapMs, syncWaitGraceMs } from './calm-sync-status.ts';
import type { NoteSummary } from './note-list.ts';
import { syncProblemLine } from './save-status-words.ts';
import type { SyncState } from './sync-state.ts';

/** Whether the server does not have the newest state of the note. */
export function noteIsLocal(
  note: Pick<NoteSummary, 'localOnly' | 'unsent'>,
): boolean {
  return note.localOnly || note.unsent;
}

/** Whether sync cannot send saves now, so a local note says so at once. */
export function syncHoldsSaves(state: SyncState, online: boolean): boolean {
  return (
    !online ||
    state.kind === 'waiting' ||
    syncProblemLine({ state, failed: false }) !== null
  );
}

/** How long one note has waited for the server. */
export type LocalWait = {
  /** The instant the note became local. */
  readonly started: number;
  /** The instant of the newest save of the note that this wait saw. */
  readonly lastEdit: number;
  /** The `updatedAt` of that save, so the next save is a new edit. */
  readonly updatedAt: string;
  /** The row says Local. */
  readonly shown: boolean;
};

/** The waits of the local notes, by file id. */
export type LocalWaits = ReadonlyMap<string, LocalWait>;

/** The instant a wait has lasted long enough to show. */
function dueAt(wait: LocalWait): number {
  return Math.min(
    wait.lastEdit + syncWaitGraceMs,
    wait.started + syncWaitCapMs,
  );
}

/**
 * The waits after the notes or the sync facts changed.
 *
 * A note that is no longer local drops its wait. A new save of a local note
 * starts the grace period again, and the cap counts from the start of the
 * wait. Returns `previous` when nothing changed, so a caller that keeps the
 * waits as state draws nothing again.
 */
export function followLocalWaits(
  previous: LocalWaits,
  notes: readonly NoteSummary[],
  now: number,
  holds: boolean,
): LocalWaits {
  const next = new Map<string, LocalWait>();
  let changed = false;
  for (const note of notes) {
    if (!noteIsLocal(note)) continue;
    const before = previous.get(note.fileId);
    const edited = before !== undefined && before.updatedAt !== note.updatedAt;
    const base: LocalWait =
      before === undefined
        ? {
            started: now,
            lastEdit: now,
            updatedAt: note.updatedAt,
            shown: false,
          }
        : edited
          ? { ...before, lastEdit: now, updatedAt: note.updatedAt }
          : before;
    const shown = base.shown || holds || now >= dueAt(base);
    const wait = shown === base.shown ? base : { ...base, shown };
    if (wait !== before) changed = true;
    next.set(note.fileId, wait);
  }
  if (!changed && next.size === previous.size) return previous;
  return next;
}

/** The next instant a wait starts to show, or `null` when none waits. */
export function nextLocalDue(waits: LocalWaits): number | null {
  let next: number | null = null;
  for (const wait of waits.values()) {
    if (wait.shown) continue;
    const due = dueAt(wait);
    if (next === null || due < next) next = due;
  }
  return next;
}

/** The file ids of the rows that say Local. */
export function shownLocalNotes(waits: LocalWaits): ReadonlySet<string> {
  return new Set(
    [...waits].flatMap(([fileId, wait]) => (wait.shown ? [fileId] : [])),
  );
}
