/**
 * What the drawer and the top bar of a phone say about the connection.
 *
 * The status line stands in the navigation drawer, which a phone keeps closed.
 * A sign in the top bar shows the same fact, and one function decides both.
 */
import type { SyncState } from './sync-state.ts';

export const offlineNoteLine = 'Offline. Your edits merge when you reconnect.';
export const reconnectingNoteLine =
  'Reconnecting. Your edits are safe on this device.';

/** A shorter loss of the connection shows no sign, so the sign never flashes. */
export const offlineSignDelayMs = 2000;

/** How long the words of the sign stay for a screen reader to take them. */
export const offlineWordsMs = 5000;

/**
 * Whether the device is offline, and the line that an open note then has.
 *
 * A browser can say that it is online on a network that reaches nothing, and
 * the failed request of sync then gives the state `waiting`.
 */
export function connectionView(facts: {
  readonly online: boolean;
  readonly state: SyncState;
  /** The connection of the open note, or `null` with no note. */
  readonly live: 'Live' | 'Reconnecting' | 'Offline' | null;
  /** The drawer states a problem, and edits are not safe. */
  readonly needsAttention: boolean;
}): { readonly offline: boolean; readonly line: string | null } {
  const offline =
    !facts.needsAttention && (!facts.online || facts.state.kind === 'waiting');
  if (facts.needsAttention || facts.live === null || facts.live === 'Live')
    return { offline, line: null };
  return { offline, line: offline ? offlineNoteLine : reconnectingNoteLine };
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
