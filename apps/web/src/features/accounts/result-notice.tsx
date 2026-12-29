import { Notice } from '@tidynotebook/ui';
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
