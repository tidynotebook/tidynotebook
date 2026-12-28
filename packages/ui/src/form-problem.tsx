import { useEffect, useLayoutEffect, useRef, type ReactNode } from 'react';
import { Notice } from './notice.tsx';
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
  /** A test in the form also states its success here. */
  readonly tone?: 'problem' | 'success';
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
    if (message !== '')
      place.current?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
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
