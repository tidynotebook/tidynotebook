import {
  overlayGap,
  overlayMargin,
  overlaySpace,
  placeOverlay,
} from './overlay-position.ts';
import { followVisibleArea, readVisibleArea } from './visible-area.ts';

let active: { anchor: HTMLElement; close: () => void } | undefined;

export function showTooltip(
  anchor: HTMLElement,
  text: string,
  keyboard: boolean,
): void {
  const popupOpen = (): boolean =>
    anchor.hasAttribute('aria-haspopup') &&
    anchor.getAttribute('aria-expanded') === 'true';
  if (
    !anchor.isConnected ||
    popupOpen() ||
    (keyboard
      ? !anchor.matches(':focus-visible')
      : !anchor.matches(':hover')) ||
    active?.anchor === anchor
  )
    return;
  active?.close();

  const tip = document.createElement('span');
  const disclosureTree = anchor.matches('[data-row-disclosure]')
    ? anchor.closest('[role="tree"]')
    : null;
  tip.setAttribute('role', 'tooltip');
  tip.setAttribute('aria-hidden', 'true');
  tip.className = disclosureTree
    ? 'pointer-events-none fixed inset-auto z-70 m-0 w-max bg-transparent'
    : 'fixed inset-auto z-70 m-0 py-1';
  const surface = document.createElement('span');
  surface.className =
    'pointer-events-auto block wrap-anywhere rounded-lg border border-overlay-edge bg-overlay p-2 text-secondary text-strong shadow-overlay';
  surface.textContent = text;
  tip.append(surface);
  (anchor.closest('[data-notes-dialog-root]') ?? document.body).append(tip);
  if (typeof tip.showPopover === 'function') {
    tip.popover = 'manual';
    tip.showPopover();
  }

  const title = anchor.getAttribute('title');
  const escape = anchor.getAttribute('data-dialog-escape');
  anchor.removeAttribute('title');
  anchor.setAttribute('data-dialog-escape', 'local');
  let timer: number | undefined;
  let dismissed = false;

  const events = new window.AbortController();
  const { signal } = events;
  const place = (): void => {
    const screen = readVisibleArea();
    const rect = anchor.getBoundingClientRect();
    if (disclosureTree !== null) {
      // Nested rows can put their disclosure farther to the right.
      let right = rect.right;
      for (const disclosure of disclosureTree.querySelectorAll(
        '[data-row-disclosure]',
      ))
        right = Math.max(right, disclosure.getBoundingClientRect().right);
      const space = overlaySpace(screen);
      const left = right + overlayGap;
      if (left < space.right) {
        surface.style.maxWidth = `${String(space.right - left)}px`;
        const height = tip.getBoundingClientRect().height;
        const center = rect.top + (rect.height - height) / 2;
        tip.style.top = `${String(Math.max(space.top, Math.min(center, space.bottom - height)))}px`;
        tip.style.left = `${String(left)}px`;
        return;
      }
    }
    surface.style.maxWidth = `${String(screen.right - screen.left - 2 * overlayMargin)}px`;
    const position = placeOverlay({
      anchor: rect,
      overlay: tip.getBoundingClientRect(),
      screen,
      align: 'start',
    });
    tip.style.top = `${String(position.top + (position.above ? overlayGap : -overlayGap))}px`;
    tip.style.left = `${String(position.left)}px`;
  };
  const stop = followVisibleArea(place);
  const observe = new window.MutationObserver(() => {
    if (!anchor.isConnected || anchor.closest('[inert]') || popupOpen())
      close();
  });
  const releaseEscape = (): void => {
    if (escape === null) anchor.removeAttribute('data-dialog-escape');
    else anchor.setAttribute('data-dialog-escape', escape);
  };
  const close = (): void => {
    window.clearTimeout(timer);
    events.abort();
    observe.disconnect();
    stop();
    tip.remove();
    if (title !== null && !anchor.hasAttribute('title'))
      anchor.setAttribute('title', title);
    if (!dismissed) releaseEscape();
    active = undefined;
  };
  active = { anchor, close };
  observe.observe(document.body, { childList: true, subtree: true });
  observe.observe(anchor, {
    attributes: true,
    attributeFilter: ['aria-expanded'],
  });
  const closeOutside = (): void => {
    window.clearTimeout(timer);
    timer = window.setTimeout(() => {
      if (!anchor.matches(':hover, :focus-visible') && !tip.matches(':hover'))
        close();
    }, 120);
  };
  anchor.addEventListener('pointerleave', closeOutside, { signal });
  anchor.addEventListener('blur', closeOutside, { signal });
  anchor.addEventListener('click', close, { signal });
  tip.addEventListener('pointerleave', closeOutside, { signal });
  window.addEventListener('scroll', place, { capture: true, signal });
  window.addEventListener(
    'keydown',
    (event) => {
      if (event.key !== 'Escape' || dismissed) return;
      if (document.activeElement === anchor) {
        event.preventDefault();
        event.stopImmediatePropagation();
      }
      dismissed = true;
      tip.remove();
      releaseEscape();
      closeOutside();
    },
    { capture: true, signal },
  );
  place();
}
