import type { SyncState } from './sync-state.ts';

export const attentionTitle = 'Needs attention';

/**
 * The save facts of the open note, as the status words read them.
 *
 * Saving is quiet: a saved, saving, offline or uploaded note shows no status
 * at all. Words appear only when work can wait or be lost without a step from
 * the person. They read existing save facts and add no telemetry.
 */
export type SaveFacts = {
  readonly state: SyncState;
  readonly failed: boolean;
  readonly noteName?: string | null;
};

/**
 * The line of the sidebar footer, or `null` when sync needs nothing.
 *
 * The footer states a problem or a pause that a person can act on or must
 * know about. A saved, saving, offline or uploading workspace shows no line.
 */
export function syncProblemLine(input: SaveFacts): string | null {
  if (input.failed) return 'Not saved';
  switch (input.state.kind) {
    case 'signed-out':
    case 'other-account':
      return 'Sign in to upload';
    case 'server-behind':
    case 'update-required':
      return 'Waiting for server update';
    case 'attention':
      return 'Needs attention';
    case 'download-limit':
      return 'Download paused';
    case 'consent':
    case 'delete-refused':
    case 'not-loaded':
    case 'stopped':
      return 'Upload paused';
    default:
      return null;
  }
}
