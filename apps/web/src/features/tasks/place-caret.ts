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
