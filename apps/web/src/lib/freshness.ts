/**
 * Whether the notes on the screen are the notes of the server.
 *
 * The device shows its local copy at once, so an open never waits for the
 * network. A copy that is days old must not look current, and an edit of it
 * must not go up as if it were. A cold open and a return after a long time
 * away therefore start a check, and the check ends when a read of the feed
 * comes back empty after it started. While the check runs, the screen says
 * that it updates, and a copy that is more than a day old takes no edit
 * (`input-hold.ts`). When the check cannot run, because the device is offline
 * or sync waits for the person, the screen says when the copy was last
 * current and edits work as offline edits do.
 */
import type { SyncState } from './sync-state.ts';

/** What the screen says about the age of the notes. */
export type Freshness =
  /** The device read every change of the server after the last check. */
  | { readonly kind: 'current' }
  /** A check runs since that time, and the copy on the screen can be behind. */
  | { readonly kind: 'checking'; readonly since: number }
  /**
   * A check cannot run now. `currentAt` is when the device last held every
   * change of the server, or `null` when the first sync has not finished.
   * `syncing` states that the check still runs after its time.
   */
  | {
      readonly kind: 'stale';
      readonly currentAt: string | null;
      readonly syncing: boolean;
    };

export const currentFreshness: Freshness = { kind: 'current' };

/**
 * How long a tab stays hidden before its return starts a check.
 *
 * A visible tab reads the feed every 15 seconds, and a hidden tab can be
 * frozen by the browser. A minute away is four missed reads, so the copy
 * can be behind by more than a person expects.
 */
export const resumeCheckAfterMs = 60_000;

/**
 * How long a check runs before the screen says so.
 *
 * Most checks end in one round trip. A line that came and went for each of
 * them would flicker on every return to the tab.
 */
export const checkNoticeDelayMs = 400;

/**
 * How long a check may run before the screen treats the copy as stale.
 *
 * A check that cannot end is a fault, not a reason to stop the person: the
 * tab that reads the feed can be another tab whose requests fail, and this
 * tab then hears nothing. After this time the header says when the copy was
 * last current and edits work as offline edits do, while the check goes on.
 */
export const checkStaleAfterMs = 15_000;

/** The sync states in which no check can end until something changes. */
function checkBlocked(state: SyncState): boolean {
  return (
    state.kind === 'waiting' ||
    state.kind === 'download-limit' ||
    state.kind === 'signed-out' ||
    state.kind === 'other-account' ||
    state.kind === 'consent' ||
    state.kind === 'update-required' ||
    state.kind === 'server-behind' ||
    state.kind === 'not-loaded' ||
    state.kind === 'stopped'
  );
}

/**
 * Whether a check that starts now can reach the server.
 *
 * `waiting` is the answer of an earlier request. The connection can be back
 * since then, mostly after a long time away, so only a device that knows that
 * it is offline counts as offline here.
 */
export function checkCanStart(online: boolean, state: SyncState): boolean {
  return online && (state.kind === 'waiting' || !checkBlocked(state));
}

/** Whether the proof time of the store ends the check that started then. */
export function checkEnded(
  checkingSince: number,
  currentAt: string | null,
): boolean {
  if (currentAt === null) return false;
  const at = Date.parse(currentAt);
  return Number.isFinite(at) && at >= checkingSince;
}

/** The freshness for these facts. */
export function freshnessOf(input: {
  /** When the running check started, or `null` when none runs. */
  readonly checkingSince: number | null;
  /** The proof time that the store holds. */
  readonly currentAt: string | null;
  readonly online: boolean;
  readonly state: SyncState;
  /** The check ran past `checkStaleAfterMs`. */
  readonly timedOut?: boolean;
}): Freshness {
  if (
    input.checkingSince === null ||
    checkEnded(input.checkingSince, input.currentAt)
  )
    return currentFreshness;
  const syncing = input.online && !checkBlocked(input.state);
  if (input.timedOut === true || !syncing)
    return { kind: 'stale', currentAt: input.currentAt, syncing };
  return { kind: 'checking', since: input.checkingSince };
}

/** Whether a return after this long hidden starts a check. */
export function resumeStartsCheck(hiddenForMs: number): boolean {
  return hiddenForMs >= resumeCheckAfterMs;
}

/** One local copy that a screen opens. */
export type OpenCopy = {
  readonly store: object;
  readonly accountId: string;
  readonly workspaceId: string;
};

/** A copy that was current, and when its screen last followed the server. */
export type CopyProof = { readonly copy: OpenCopy; readonly servedAt: number };

/** Whether two screens open the same copy. */
export function isSameCopy(one: OpenCopy, other: OpenCopy): boolean {
  return (
    one.store === other.store &&
    one.accountId === other.accountId &&
    one.workspaceId === other.workspaceId
  );
}

/**
 * Whether a copy that opens again is still current without a check.
 *
 * The application rests while the person reads new terms. A short rest is no
 * longer than a short time in a hidden tab, so it needs no check either.
 */
export function keepsProof(
  proof: CopyProof | null,
  copy: OpenCopy,
  now: number,
): boolean {
  return (
    proof !== null &&
    isSameCopy(proof.copy, copy) &&
    !resumeStartsCheck(now - proof.servedAt)
  );
}

/**
 * The words of the header for one freshness, or `null` for none.
 *
 * `ago` is the phrase of `relativeTime` for the proof time.
 */
export function freshnessLine(
  freshness: Freshness,
  ago: string,
): string | null {
  if (freshness.kind === 'current') return null;
  if (freshness.kind === 'checking') return 'Updating';
  if (freshness.currentAt !== null && ago !== '') return `Updated ${ago}`;
  return freshness.syncing ? 'Still syncing' : 'Not synced yet';
}

/**
 * The words of the header of a phone, where the name of the note shares the
 * row. `ago` is the narrow phrase, such as `3d ago`, and the full words go to
 * a screen reader.
 */
export function freshnessPhoneLine(
  freshness: Freshness,
  ago: string,
): string | null {
  if (freshness.kind === 'stale' && freshness.currentAt !== null && ago !== '')
    return ago;
  return freshnessLine(freshness, ago);
}
