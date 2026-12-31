/**
 * A short message with one optional action.
 *
 * The notice is a live region, so assistive technology reads it without a
 * focus move. A `problem` notice is assertive because it reports something
 * the person must answer; every other tone is polite.
 *
 * A tone is a fill and a mark, and never a text colour alone. The fill is the
 * derived surface of that tone, and the mark is one icon in the tone colour,
 * so a person who does not separate the hues still reads which tone this is.
 * The message takes the strong text, which the contrast test holds on every
 * fill of the product, and the notice carries no edge: the fill is the
 * boundary.
 */
import { Children, type ReactNode } from 'react';
import { AlertCircleIcon, CheckIcon, InfoIcon } from './icons.tsx';
import { Button } from './controls.tsx';
import { CardMessageRow } from './card-rows.tsx';
import { Inline } from './primitives.tsx';

/** What kind of message the notice carries. */
export type NoticeTone = 'info' | 'success' | 'problem';

/** The fill, the mark colour and the mark of one tone. */
const tones: Readonly<
  Record<NoticeTone, { readonly classes: string; readonly mark: ReactNode }>
> = {
  info: {
    classes: 'bg-accent-surface text-accent',
    mark: <InfoIcon />,
  },
  success: {
    classes: 'bg-success-surface text-success',
    mark: <CheckIcon />,
  },
  problem: {
    classes: 'bg-danger-surface text-danger',
    mark: <AlertCircleIcon />,
  },
};

/** A live message row. */
export function Notice({
  tone = 'info',
  message,
  children,
  className,
  onDismiss,
  alignMark = 'center',
  actionsBelow = false,
  compact = false,
}: {
  readonly tone?: NoticeTone | undefined;
  readonly message: ReactNode;
  /** Actions of the notice, such as Undo or Reload. */
  readonly children?: ReactNode | undefined;
  readonly className?: string | undefined;
  /** Removes the notice when the person selects Dismiss. */
  readonly onDismiss?: (() => void) | undefined;
  readonly alignMark?: 'center' | 'start';
  /** On a phone the actions stand below a long message, not beside it. */
  readonly actionsBelow?: boolean;
  readonly compact?: boolean;
}): ReactNode {
  const chosen = tones[tone];
  const dismiss =
    onDismiss === undefined ? null : (
      <Button onClick={onDismiss}>Dismiss</Button>
    );
  // The actions go below a message together when it has no room beside them.
  const hasActions = Children.toArray(children).length > 0;
  return (
    <CardMessageRow>
      <Inline
        wrap
        align="center"
        gap={compact ? 2 : 4}
        pad={compact ? 2 : { fine: 3, coarse: 4 }}
        className={`rounded-lg text-body ${chosen.classes} ${className ?? ''}`}
        role={tone === 'problem' ? 'alert' : 'status'}
        aria-live={tone === 'problem' ? 'assertive' : 'polite'}
      >
        <span
          className={`inline-flex shrink-0 items-center ${alignMark === 'start' ? 'self-start pt-1' : ''}`}
          aria-hidden="true"
        >
          {chosen.mark}
        </span>
        <span className="min-w-0 grow basis-28 text-strong">{message}</span>
        {hasActions ? (
          <Inline
            wrap
            gap={compact ? 2 : 4}
            justify="end"
            className={`ms-auto min-w-0 ${actionsBelow ? 'narrow-coarse:basis-full' : ''}`}
          >
            {children}
            {dismiss}
          </Inline>
        ) : (
          dismiss
        )}
      </Inline>
    </CardMessageRow>
  );
}
