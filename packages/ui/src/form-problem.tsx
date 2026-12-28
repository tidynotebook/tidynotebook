import { useEffect, useLayoutEffect, useRef, type ReactNode } from 'react';
import { Notice, type NoticeTone } from './notice.tsx';
import { placeProblem } from './problem-place.ts';

/**
 * The failure of a form that belongs to no field. It stands below the button
 * while there is room, so the button keeps its place, and comes into view on a
 * small screen.
 */
export function FormProblem({
  id,
  message,
  tone = 'problem',
  children,
}: {
  readonly id?: string | undefined;
  /** The form also states here what it waits for, or the result of a test. */
  readonly tone?: NoticeTone;
  /** An empty text shows nothing. */
  readonly message: string;
  /** Actions of the notice, such as a link to the plans. */
  readonly children?: ReactNode;
}): ReactNode {
  const place = useRef<HTMLDivElement>(null);
  useLayoutEffect(
    () => (place.current ? placeProblem(place.current) : undefined),
    [message],
  );
  useEffect(() => {
    const box = place.current;
    if (!box || message === '') return;
    box.scrollIntoView({ block: 'nearest', inline: 'nearest' });
    // The button that is off while a request runs drops the focus.
    if (document.activeElement === document.body)
      Array.from(
        (box.closest('form') ?? box.parentElement)?.querySelectorAll(
          'button',
        ) ?? [],
      )
        .findLast((button) => !button.disabled)
        ?.focus({ preventScroll: true });
  }, [message]);
  if (message === '') return null;
  return (
    <div ref={place} id={id}>
      <Notice tone={tone} message={message}>
        {children}
      </Notice>
    </div>
  );
}
