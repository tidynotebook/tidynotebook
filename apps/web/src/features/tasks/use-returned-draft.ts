import { useEffect } from 'react';
import type { EarlyText } from './early-editor.tsx';

/** Puts the caret where it was in the small editor, or at the end of the name. */
export function placeCaret(
  name: HTMLTextAreaElement,
  description: HTMLTextAreaElement | null,
  caret: EarlyText | undefined,
): void {
  const field = (caret?.inDescription && description) || name;
  const end = field.value.length;
  if (field === description) field.focus();
  field.setSelectionRange(caret?.from ?? end, caret?.to ?? end);
}

/** Shows the draft of a failed save, once the editor has no other words. */
export function useReturnedDraft(
  isEmpty: boolean,
  takeBack: (() => void) | undefined,
): void {
  useEffect(() => {
    if (isEmpty) takeBack?.();
  }, [isEmpty, takeBack]);
}
