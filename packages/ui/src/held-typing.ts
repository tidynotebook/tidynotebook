import { isComposingKey } from './composition.ts';
import { isTouchInput } from './input-focus.ts';

/**
 * Keeps the keys of a person while the code of a view with a text field loads.
 *
 * The page keeps the focus during the load, so a fast writer who opens the
 * search and types would change the open note. A field of its own takes the
 * keys instead of a key listener, so an input method, a paste and Backspace
 * work as in each other field.
 */
export type HeldTyping = {
  readonly field: HTMLInputElement | HTMLTextAreaElement;
  /** Takes the focus, also again after the person left the field. */
  readonly focus: () => void;
  /** Waits until no input method is in the middle of a word. */
  readonly settled: () => Promise<void>;
  /** Gives the focus back to where it was, and answers the typed text. */
  readonly end: () => string;
};

/**
 * `cancel` runs when the person presses Escape. A modal frame gives its own
 * `place`, because the rest of the page takes no focus behind it. A text that
 * can have more than one line needs a `textarea`.
 */
export function holdTyping(
  label: string,
  cancel: () => void,
  place: HTMLElement = document.body,
  kind: 'input' | 'textarea' = 'input',
): HeldTyping {
  let before = document.activeElement;
  let composing = false;
  const field = document.createElement(kind);
  field.autocomplete = 'off';
  field.tabIndex = -1;
  // The keyboard of a touch screen waits for the field of the view itself.
  if (isTouchInput()) field.inputMode = 'none';
  field.setAttribute('aria-label', label);
  field.className = 'sr-only fixed left-0 top-0';
  // Without this, Safari makes a no-break space of a space at an end.
  field.style.whiteSpace = 'pre';
  const keys: HTMLElement = field;
  keys.addEventListener('compositionstart', () => {
    composing = true;
  });
  keys.addEventListener('compositionend', () => {
    composing = false;
  });
  keys.addEventListener('keydown', (event) => {
    if (event.key === 'Tab') event.preventDefault();
    if (event.key !== 'Escape' || isComposingKey(event)) return;
    event.preventDefault();
    event.stopPropagation();
    cancel();
  });
  place.append(field);
  field.focus({ preventScroll: true });
  return {
    field,
    focus: () => {
      const active = document.activeElement;
      if (active === field) return;
      if (before === null || !before.isConnected) before = active;
      field.focus({ preventScroll: true });
    },
    settled: async () => {
      // One key can end a syllable and start the next one.
      while (composing)
        await new Promise((resolve) => {
          // Safari changes the value after this event.
          field.addEventListener(
            'compositionend',
            () => setTimeout(resolve, 0),
            { once: true },
          );
        });
    },
    end: () => {
      if (document.activeElement === field && before instanceof HTMLElement)
        before.focus({ preventScroll: true });
      field.remove();
      return field.value;
    },
  };
}
