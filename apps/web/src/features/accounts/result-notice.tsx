import { Toast } from '@tidynotebook/ui';
import { useLayoutEffect, useRef, type ReactNode } from 'react';

/** What an action on a list reports. An empty text reports nothing. */
export type ListOutcome = {
  readonly failure?: string | undefined;
  readonly notice?: string | undefined;
};

/**
 * The result of an action on a long list. It stands over the page, so the
 * person reads it from each place in the list and no row moves.
 */
export function ListResult({
  failure = '',
  notice = '',
  isCovered = false,
  endsList = false,
  onDismiss,
}: ListOutcome & {
  /** An open dialog shows the message itself. */
  readonly isCovered?: boolean;
  /**
   * This is the last part of a scrolled list. It then adds space, so that the
   * last row can move above the message. The space stays after the message
   * goes, because the rows would move under a finger that presses again.
   */
  readonly endsList?: boolean;
  readonly onDismiss: () => void;
}): ReactNode {
  const card = useRef<HTMLDivElement | null>(null);
  const space = useRef<HTMLDivElement | null>(null);
  const message = isCovered ? '' : failure || notice;
  useLayoutEffect(() => {
    if (card.current === null || space.current === null) return;
    const height = Math.max(
      card.current.offsetHeight,
      space.current.offsetHeight,
    );
    space.current.hidden = false;
    space.current.style.height = `${height}px`;
  }, [message]);
  return (
    <>
      {endsList && <div ref={space} hidden />}
      {message !== '' && (
        <Toast
          ref={card}
          tone={failure === '' ? 'status' : 'problem'}
          message={message}
          onDismiss={onDismiss}
        />
      )}
    </>
  );
}
