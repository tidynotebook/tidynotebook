/**
 * When the top bar of a phone shows that the device is offline.
 *
 * The status line stands in the navigation drawer, which a phone keeps closed.
 * The sign in the top bar reads the same facts, so both say the same.
 */
import type { SyncState } from './sync-state.ts';

export const offlineNoteLine = 'Offline. Your edits merge when you reconnect.';

/** A shorter loss of the connection shows no sign, so the sign never flashes. */
export const offlineSignDelayMs = 2000;

/**
 * Whether the device is offline and nothing worse needs the person.
 *
 * A browser can say that it is online on a network that reaches nothing, and
 * the failed request of sync then gives the state `waiting`.
 */
export function showsOffline(facts: {
  readonly online: boolean;
  readonly state: SyncState;
  /** The line of the drawer states a problem, and edits are not safe. */
  readonly needsAttention: boolean;
}): boolean {
  return (
    !facts.needsAttention && (!facts.online || facts.state.kind === 'waiting')
  );
}

/**
 * Reports the sign for one offline period and returns its end.
 *
 * The sign comes after the delay and goes at once.
 */
export function followOffline(report: (shown: boolean) => void): () => void {
  const timer = setTimeout(() => report(true), offlineSignDelayMs);
  return () => {
    clearTimeout(timer);
    report(false);
  };
}
