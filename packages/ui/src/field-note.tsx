import type { ReactNode } from 'react';
import { WrapText } from './inline-text.tsx';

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
}: {
  readonly id: string;
  readonly hint?: string | undefined;
  readonly error?: string | undefined;
  readonly canFail?: boolean;
  /** Holds the lines of this error, for a text that wraps when it is large. */
  readonly longestError?: string | undefined;
}): ReactNode {
  const shown = canFail || Boolean(hint) || Boolean(error);
  return (
    <div
      className={`${shown ? 'grid' : 'hidden field-line:grid'} text-secondary *:col-start-1 *:row-start-1 *:m-0`}
      data-can-fail={canFail ? '' : undefined}
    >
      <span className="invisible">{longestError ?? '\u00a0'}</span>
      {hint ? (
        <p className={error ? 'invisible' : 'text-muted'} id={`${id}-hint`}>
          <WrapText>{hint}</WrapText>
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
