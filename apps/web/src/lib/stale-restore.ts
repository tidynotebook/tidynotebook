import { problemCode } from './problem-text.ts';

/** Whether a newer version came after History read the list. */
export const isStaleRestore = (error: unknown): boolean =>
  problemCode(error) === 'stale_head';

/**
 * What a person reads when History shows the newer version. It does not
 * restore by itself, because nobody saw the new text yet.
 */
export const staleRestoreMessage =
  'Nothing was restored, because this note has a newer version now. It is in the list. To restore, select Restore again.';
