/**
 * The one way to make a note on this device.
 *
 * To make a note is a natural boundary, so its first version waits in the queue
 * at once. The queue change wakes the sync engine, so the note reaches the
 * server with no edit. The checkpoint writes the first draft in its own
 * transaction, so either both exist or neither does. A draft that is written
 * alone states no document, and it hides the keys of the editor that opens it.
 */
import { saveCheckpointMessage } from './checkpoints.ts';
import type { Draft, LocalStore } from './local-port.ts';

/** The part of the local store that making a note uses. */
export type NoteCreationStore = Pick<LocalStore, 'checkpoint'>;

/** Writes one new note and queues its create. */
export async function createNote(
  local: NoteCreationStore,
  draft: Draft,
): Promise<void> {
  await local.checkpoint(draft, saveCheckpointMessage, 'text');
}
