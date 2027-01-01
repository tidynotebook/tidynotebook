/**
 * Decides when the focus ring shows.
 *
 * The ring shows only on focus that a person moved with a navigation key: Tab
 * and Shift+Tab, or an arrow, Home, End, Page Up or Page Down key on a control
 * that is not a text field. Every other focus change hides it: a pointer
 * press, typing, a shortcut, and focus that the application moves by itself,
 * such as a dialog that opens or closes or a route that changes. The state is
 * `data-focus-ring` on the root element, which the shared `focus-visible`
 * variant reads. A page without this script keeps the browser rules.
 */
type FocusRing = 'visible' | 'hidden';

const navigationKey =
  /^(Tab|Arrow(Up|Down|Left|Right)|Home|End|Page(Up|Down))$/;

const textEntry =
  'textarea, [contenteditable]:not([contenteditable="false"]), input:not([type="button"], [type="checkbox"], [type="color"], [type="file"], [type="image"], [type="radio"], [type="range"], [type="reset"], [type="submit"])';

function isTextEntry(target: EventTarget | null): boolean {
  return (
    typeof Element !== 'undefined' &&
    target instanceof Element &&
    target.closest(textEntry) !== null
  );
}

export function trackFocusInput(document: Document): void {
  const root = document.documentElement;
  const view = document.defaultView;
  let navigating = false;
  let navigationTimer: ReturnType<typeof setTimeout> | undefined;
  let focused: EventTarget | null = null;
  const setRing = (ring: FocusRing): void => {
    if (root.dataset['focusRing'] !== ring) root.dataset['focusRing'] = ring;
  };

  document.addEventListener('pointerdown', () => setRing('hidden'), true);
  document.addEventListener(
    'keydown',
    (event) => {
      if (
        event.isComposing ||
        event.altKey ||
        event.ctrlKey ||
        event.metaKey ||
        !navigationKey.test(event.key)
      )
        return;
      // A text field keeps its own arrow keys, and Tab in the editor indents.
      // Only a focus change that the key causes shows the ring there.
      if (isTextEntry(event.target)) {
        if (event.key !== 'Tab') return;
      } else {
        setRing('visible');
      }
      navigating = true;
      clearTimeout(navigationTimer);
      // The browser moves focus for Tab after the keydown dispatch ends.
      navigationTimer = setTimeout(() => (navigating = false));
    },
    true,
  );
  document.addEventListener(
    'focusin',
    (event) => {
      // A window that takes the focus back gives it to the same element.
      if (event.target === focused) return;
      focused = event.target;
      setRing(navigating ? 'visible' : 'hidden');
    },
    true,
  );
  view?.addEventListener('blur', () => {
    navigating = false;
  });
}

/** Whether the ring shows on the focus of the page. */
export const focusRingShows = (): boolean =>
  document.documentElement.dataset['focusRing'] === 'visible';

/** Shows the ring on focus that the application moved, or did not move. */
export function showFocusRing(): void {
  document.documentElement.dataset['focusRing'] = 'visible';
}

/** Whether the element has the focus and shows the focus ring. */
export function hasVisibleFocus(element: HTMLElement): boolean {
  if (!element.matches(':focus')) return false;
  const ring = element.ownerDocument.documentElement.dataset['focusRing'];
  if (ring === undefined) return element.matches(':focus-visible');
  return ring === 'visible';
}
