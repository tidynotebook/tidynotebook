import { Toast } from '@tidynotebook/ui';
import type { ReactNode } from 'react';

/**
 * The result of an action on a long list. It stands over the page, so the
 * person reads it from each place in the list and no row moves.
 */
export function ListResult({
  messages,
  isCovered = false,
  onDismiss,
}: {
  /** The first one with a text shows. */
  readonly messages: readonly string[];
  /** An open dialog shows the message itself. */
  readonly isCovered?: boolean;
  readonly onDismiss: () => void;
}): ReactNode {
  const message = messages.find((text) => text !== '');
  return message === undefined || isCovered ? null : (
    <Toast message={message} onDismiss={onDismiss} />
  );
}
