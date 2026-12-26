import { Inset, Notice } from '@tidynotebook/ui';
import type { ReactNode } from 'react';

type Result = {
  readonly tone: 'success' | 'problem';
  readonly message: string;
};

/**
 * The result of an action on a long list. It stays at the top of the visible
 * part, so the person reads it and does not lose the place in the list.
 */
export function ListResult({ tone, message }: Result): ReactNode {
  return message === '' ? null : (
    <div className="sticky top-0 z-10">
      <Notice tone={tone} message={message} />
    </div>
  );
}

/**
 * The result of a form with a body that scrolls. It stands between the body
 * and the footer, so it is always in view and covers no field.
 */
export function FormResult({ tone, message }: Result): ReactNode {
  return message === '' ? null : (
    <Inset padX={{ fine: 6, coarse: 4 }} padY={3} className="shrink-0">
      <div className="w-full fine:max-w-lg">
        <Notice tone={tone} message={message} />
      </div>
    </Inset>
  );
}
