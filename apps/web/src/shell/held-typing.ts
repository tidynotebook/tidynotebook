/**
 * Keeps the keys of a person while the code of a view with a text field loads.
 *
 * The page keeps the focus during the load, so a fast writer who opens the
 * search and types would change the open note. A field of its own takes the
 * keys instead of a key listener, so an input method, a paste and Backspace
 * work as in each other field.
 */
export type HeldTyping = {
  /** Gives the focus back to where it was, and answers the typed text. */
  readonly end: () => string;
};

/** `cancel` runs when the person presses Escape. */
export function holdTyping(label: string, cancel: () => void): HeldTyping {
  const before = document.activeElement;
  const field = document.createElement('input');
  field.type = 'text';
  field.autocomplete = 'off';
  field.setAttribute('aria-label', label);
  field.className = 'sr-only fixed left-0 top-0';
  field.addEventListener('keydown', (event) => {
    if (event.key === 'Tab') event.preventDefault();
    if (event.key !== 'Escape' || event.isComposing) return;
    event.preventDefault();
    event.stopPropagation();
    cancel();
  });
  document.body.append(field);
  field.focus({ preventScroll: true });
  return {
    end: () => {
      if (document.activeElement === field && before instanceof HTMLElement)
        before.focus({ preventScroll: true });
      field.remove();
      return field.value;
    },
  };
}

/** Types the text in the field that has the focus, as the person would. */
export function typeInFocusedField(text: string): void {
  const field = document.activeElement;
  if (text === '' || !(field instanceof HTMLInputElement)) return;
  field.setRangeText(
    field.maxLength < 0 ? text : text.slice(0, field.maxLength),
    field.selectionStart ?? 0,
    field.selectionEnd ?? 0,
    'end',
  );
  field.dispatchEvent(new InputEvent('input', { bubbles: true, data: text }));
}
