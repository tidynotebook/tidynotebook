import type { FocusEvent } from 'react';
import { taskRowEditClassNames } from '@tidynotebook/ui';

/** The card of a task editor. It marks its own edge while a text has the focus. */
export const editorCard = (isRow: boolean) => ({
  className: `data-text-focus:outline-offset-0 data-text-focus:outline-edge-line md:flex-row md:flex-wrap${isRow ? ' ' + taskRowEditClassNames.card : ''}`,
  onFocus({ currentTarget, target }: FocusEvent<HTMLElement>) {
    if (target instanceof HTMLTextAreaElement && currentTarget.contains(target))
      currentTarget.setAttribute('data-text-focus', '');
  },
  onBlur({ currentTarget, target }: FocusEvent<HTMLElement>) {
    if (target instanceof HTMLTextAreaElement)
      currentTarget.removeAttribute('data-text-focus');
  },
});
