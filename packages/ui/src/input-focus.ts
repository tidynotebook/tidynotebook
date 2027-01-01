/** Touch screens wait for a direct input tap before showing their keyboard. */
export function isTouchInput(): boolean {
  return (
    typeof window !== 'undefined' &&
    (navigator.maxTouchPoints > 0 ||
      window.matchMedia('(pointer: coarse)').matches)
  );
}

/**
 * The type of a text input, and the settings that go with it.
 *
 * `exact` shows its text, such as the password of a published link. The
 * device must not check, change, fill in or save that text.
 */
export function inputSettings(
  type: string | undefined,
): React.InputHTMLAttributes<HTMLInputElement> {
  if (type !== 'exact' && type !== 'shown-password')
    return { type: type ?? 'text' };
  return {
    type: 'text',
    ...(type === 'exact' ? { autoComplete: 'off' } : {}),
    autoCapitalize: 'none',
    autoCorrect: 'off',
    spellCheck: false,
  };
}

/** Types the text in the field that has the focus, as the person would. */
export function typeInFocusedField(text: string): void {
  const field = document.activeElement;
  if (text === '') return;
  if (
    !(field instanceof HTMLInputElement) &&
    !(field instanceof HTMLTextAreaElement)
  )
    return;
  // A checkbox and a button are inputs too, and have no selection.
  if (field.selectionStart === null) return;
  field.setRangeText(
    field.maxLength < 0 ? text : text.slice(0, field.maxLength),
    field.selectionStart,
    field.selectionEnd ?? field.selectionStart,
    'end',
  );
  field.dispatchEvent(new InputEvent('input', { bubbles: true, data: text }));
}
