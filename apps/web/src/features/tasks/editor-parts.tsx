/** The parts that the small and the full task editor have in common. */
import type { FocusEvent, RefObject } from 'react';
import {
  inlineTextAreaClassName,
  taskRowEditClassNames,
} from '@tidynotebook/ui';
import { taskTextFieldClassName } from './title-field-classes.ts';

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

export function DescriptionField({
  field,
  value,
  readOnly = false,
  change,
}: {
  field: RefObject<HTMLTextAreaElement | null>;
  value: string;
  readOnly?: boolean;
  change: (value: string) => void;
}) {
  return (
    <div
      className={`${taskTextFieldClassName} ${taskRowEditClassNames.description}`}
    >
      <textarea
        ref={field}
        rows={1}
        aria-label="Description"
        placeholder="Description"
        enterKeyHint="done"
        value={value}
        readOnly={readOnly}
        className={inlineTextAreaClassName('description')}
        onChange={(event) => change(event.currentTarget.value)}
      />
    </div>
  );
}
