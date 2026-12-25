import { productName } from '@tidynotebook/core';
import type { SyncState, SyncDot } from './sync-state.ts';

/**
 * One plain sentence for a sync state.
 *
 * `noteName` is the name of the note the state refers to, when the caller
 * could read it. The sentence never shows a path with its `.md` suffix and
 * never shows an identifier.
 */
export function syncStateMessage(
  state: SyncState,
  noteName: string | null = null,
): string {
  const named = noteName === null || noteName === '' ? 'A note' : noteName;
  if (state.kind === 'starting') return 'Connecting to the server.';
  if (state.kind === 'in-step') return 'Everything is saved to the server.';
  if (state.kind === 'sending') return 'Sending your save to the server.';
  if (state.kind === 'waiting')
    return 'No connection. Saves wait on this device.';
  if (state.kind === 'download-limit')
    return 'Sync waits for the next month. Saves wait here.';
  // The status only states the fact. The Needs attention link below it is
  // the way to the saves, so the cause has one message and one action.
  if (state.kind === 'attention')
    return state.parked === 1
      ? '1 save needs attention.'
      : `${String(state.parked)} saves need attention.`;
  if (state.kind === 'delete-refused')
    return `${named} changed on another device. It is kept.`;
  if (state.kind === 'signed-out') return 'The session ended. Sign in to save.';
  if (state.kind === 'other-account')
    return 'Another account signed in. Your work waits.';
  if (state.kind === 'consent') return 'Accept the new terms to save.';
  if (state.kind === 'update-required')
    return `Update ${productName} to save to the server.`;
  if (state.kind === 'server-behind') return 'Saves wait for a server update.';
  if (state.kind === 'not-loaded')
    return 'Sync did not load. Your work is on this device.';
  return 'Saving stopped. Your work is on this device.';
}

/** Whether a state asks the person to do something. */
export function syncNeedsAttention(state: SyncState): boolean {
  return (
    state.kind === 'attention' ||
    state.kind === 'signed-out' ||
    state.kind === 'other-account' ||
    state.kind === 'consent' ||
    state.kind === 'stopped' ||
    state.kind === 'not-loaded' ||
    state.kind === 'delete-refused' ||
    state.kind === 'update-required'
  );
}

/**
 * Which dot one state shows.
 *
 * A device with no connection is pending and not a failure: the saves are on
 * the device and they go up when the connection returns.
 */
export function syncDot(state: SyncState, online: boolean): SyncDot {
  if (syncNeedsAttention(state)) return 'attention';
  if (!online) return 'pending';
  return state.kind === 'in-step' ? 'saved' : 'pending';
}

/** What the sidebar footer shows: one sentence and one dot. */
export type SyncFooter = {
  readonly line: string;
  readonly dot: SyncDot;
};

/**
 * The sentence and the dot of the sidebar footer.
 *
 * The open note reports pending work before a checkpoint enters the queue.
 * That fact prevents a server-saved claim while the queue is still empty.
 * Sync only knows about work that reached local storage. When a write of the
 * open note to local storage fails, the typed text is only in this tab, so a
 * line that reads that everything is saved would be false. That failure then
 * takes the footer, and the note itself states the cause and the step that
 * helps, so the footer only points at it.
 */
export function syncFooter(input: {
  readonly state: SyncState;
  readonly online: boolean;
  readonly noteName: string | null;
  readonly openNoteWriteFailed: boolean;
  readonly openNotePending?: boolean;
}): SyncFooter {
  if (input.openNoteWriteFailed)
    return {
      line: 'The open note is not saved.',
      dot: 'attention',
    };
  if (input.online && input.state.kind === 'in-step' && input.openNotePending)
    return { line: 'Saving the open note to the server.', dot: 'pending' };
  return {
    line: input.online
      ? syncStateMessage(input.state, input.noteName)
      : 'No connection. Notes stay on this device.',
    dot: syncDot(input.state, input.online),
  };
}
