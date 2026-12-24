import type { MouseEvent } from 'react';

/**
 * Moves the focus to the element that a link inside the page names, and keeps
 * the address. The part after `#` can hold the place of a page, such as the
 * open tag, so the link must not replace it.
 */
export function skipToContent(event: MouseEvent<HTMLAnchorElement>): void {
  const target = document.querySelector<HTMLElement>(
    event.currentTarget.hash || 'main',
  );
  if (target === null) return;
  event.preventDefault();
  target.tabIndex = -1;
  target.focus();
  target.addEventListener('blur', () => target.removeAttribute('tabindex'), {
    once: true,
  });
}
