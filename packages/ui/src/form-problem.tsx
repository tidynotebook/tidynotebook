import { useEffect, useLayoutEffect, useRef, type ReactNode } from 'react';
import { focusOutlineInset } from './control-classes.ts';
import { Notice, type NoticeTone } from './notice.tsx';
import { placeProblem } from './problem-place.ts';
import { useHiddenEnd } from './use-hidden-end.ts';

/**
 * The failure of a form that belongs to no field. It stands below the button
 * while there is room, so the button keeps its place, and comes into view on a
 * small screen.
 */
export function FormProblem(props: FormProblemProps): ReactNode {
  return props.message === '' ? null : <ProblemBox {...props} />;
}

type FormProblemProps = {
  readonly id?: string | undefined;
  /** The form also states here what it waits for, or the result of a test. */
  readonly tone?: NoticeTone;
  /** An empty text shows nothing. */
  readonly message: string;
  /** Actions of the notice, such as a link to the plans. */
  readonly children?: ReactNode;
};

function ProblemBox({
  id,
  message,
  tone = 'problem',
  children,
}: FormProblemProps): ReactNode {
  const place = useRef<HTMLDivElement>(null);
  const { scrolls } = useHiddenEnd(place);
  useLayoutEffect(
    () => (place.current ? placeProblem(place.current) : undefined),
    [message],
  );
  useEffect(() => {
    const box = place.current;
    if (!box) return;
    box.scrollIntoView({ block: 'nearest', inline: 'nearest' });
    // A button that turns off with the result, such as Save, drops the focus.
    // Another button would act on the next press, so the message takes it.
    if (document.activeElement === document.body)
      box.focus({ preventScroll: true });
  }, [message]);
  return (
    <div
      ref={place}
      id={id}
      // oxlint-disable-next-line jsx-a11y/no-noninteractive-tabindex -- The keyboard scrolls a box only when the box can take the focus.
      tabIndex={scrolls ? 0 : -1}
      data-form-problem=""
      className={`overflow-y-auto overscroll-contain rounded-lg lg:max-h-dialog-problem data-above:order-first ${focusOutlineInset}`}
    >
      <Notice tone={tone} message={message}>
        {children}
      </Notice>
    </div>
  );
}
