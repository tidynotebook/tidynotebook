import { problemCode } from './problem-text.ts';

/**
 * What a person reads when a newer version came after History read the list,
 * or `null` for another failure.
 *
 * History then shows that version and does not restore by itself, because
 * nobody saw the new text yet.
 */
export function staleRestoreMessage(error: unknown): string | null {
  return problemCode(error) === 'stale_head'
    ? 'Nothing was restored, because this note has a newer version now. It is in the list. To restore, select Restore again.'
    : null;
}
