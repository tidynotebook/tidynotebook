import { useEffect, type ReactNode } from 'react';
import { WrapText } from './inline-text.tsx';

/** An error of the usual length: one line on a phone, more when text is large. */
const usualError = 'The server had a problem. Try again in a moment.';

/**
 * The text below a field: its help, or its error in the same place.
 *
 * A field that can show an error holds the line for it at rest, so an error
 * moves nothing. The other fields of the same column hold a line too, so the
 * space between them is even. `field-line` in the stylesheet finds them.
 */
export function FieldNote({
  id,
  hint,
  error,
  canFail = false,
  longestError,
  oneLine = false,
  takesFocus = true,
}: {
  readonly id: string;
  readonly hint?: string | undefined;
  readonly error?: string | undefined;
  readonly canFail?: boolean;
  /** Holds the lines of this error in place of one of the usual length. */
  readonly longestError?: string | undefined;
  /** Cuts a help that changes while the person types, so it adds no line. */
  readonly oneLine?: boolean;
  /** Off for a field that also saves when the person leaves it. */
  readonly takesFocus?: boolean;
}): ReactNode {
  // The button that is off while a request runs drops the focus. The person
  // then goes on at the field that the answer is about.
  useEffect(() => {
    if (takesFocus && error && document.activeElement === document.body)
      document.getElementById(id)?.focus();
  }, [error, id, takesFocus]);
  const shown = canFail || Boolean(hint) || Boolean(error);
  return (
    <div
      className={`${shown ? 'grid' : 'hidden field-line:grid'} grid-cols-1 text-secondary *:col-start-1 *:row-start-1 *:m-0`}
      data-can-fail={canFail ? '' : undefined}
    >
      <span className="invisible">
        {longestError ?? (canFail ? usualError : '\u00a0')}
      </span>
      {hint ? (
        <p
          className={`${error ? 'invisible' : 'text-muted'}${oneLine ? ' truncate' : ''}`}
          id={`${id}-hint`}
        >
          {oneLine ? hint : <WrapText>{hint}</WrapText>}
        </p>
      ) : null}
      {error ? (
        <p
          className="whitespace-pre-line text-danger"
          id={`${id}-error`}
          role="alert"
        >
          {error}
        </p>
      ) : null}
    </div>
  );
}
