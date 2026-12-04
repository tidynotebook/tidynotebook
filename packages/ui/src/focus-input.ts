export function trackFocusInput(document: Document): void {
  const root = document.documentElement;
  const setInput = (input: 'keyboard' | 'pointer'): void => {
    if (root.dataset['focusInput'] !== input)
      root.dataset['focusInput'] = input;
  };
  document.addEventListener('pointerdown', () => setInput('pointer'), true);
  document.addEventListener(
    'keydown',
    (event) => {
      if (event.isComposing) return;
      if (
        event.key === 'Tab' ||
        event.key === 'Escape' ||
        /^(Arrow(Up|Down|Left|Right)|Home|End|Page(Up|Down))$/.test(event.key)
      ) {
        setInput('keyboard');
      } else if (
        (event.key === 'Enter' || event.key === ' ') &&
        !document.activeElement?.closest(
          'input, textarea, [contenteditable]:not([contenteditable="false"])',
        )
      ) {
        setInput('keyboard');
      }
    },
    true,
  );
  // Assistive technology can activate a control without a pointer or key event.
  document.addEventListener(
    'click',
    (event) => {
      if (event.isTrusted && event.detail === 0) setInput('keyboard');
    },
    true,
  );
}

export function hasVisibleFocus(element: HTMLElement): boolean {
  const input = element.ownerDocument.documentElement.dataset['focusInput'];
  return (
    input !== 'pointer' &&
    element.matches(input === 'keyboard' ? ':focus' : ':focus-visible')
  );
}
