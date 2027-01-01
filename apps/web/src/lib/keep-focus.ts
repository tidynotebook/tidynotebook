/**
 * Gives the focus to the page when the control that had it is gone, so the
 * next Tab and a screen reader go on from the page and not from its start.
 */
export function keepFocusInPage(): void {
  window.requestAnimationFrame(() => {
    const page = document.querySelector('main');
    if (page === null || document.activeElement !== document.body) return;
    page.tabIndex = -1;
    page.addEventListener('blur', () => page.removeAttribute('tabindex'), {
      once: true,
    });
    page.focus({ preventScroll: true });
  });
}
