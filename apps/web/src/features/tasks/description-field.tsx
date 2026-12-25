import type { RefObject } from 'react';
import {
  inlineTextAreaClassName,
  taskRowEditClassNames,
} from '@tidynotebook/ui';
import { taskTextFieldClassName } from './title-field-classes.ts';

/** The description in the small and the full task editor. */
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
