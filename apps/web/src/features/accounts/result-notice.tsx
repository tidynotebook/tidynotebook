import { Toast } from '@tidynotebook/ui';
import type { ReactNode } from 'react';

/**
 * The result of an action on a long list. It stands over the page, so the
 * person reads it from each place in the list and no row moves.
 */
export function ListResult({
  message,
  onDismiss,
}: {
  /** An empty text shows nothing. */
  readonly message: string;
  readonly onDismiss: () => void;
}): ReactNode {
  return message === '' ? null : (
    <Toast message={message} onDismiss={onDismiss} />
  );
}
