import {
  overlayGap,
  overlayMargin,
  overlaySpace,
  placeOverlay,
} from './overlay-position.ts';
import { followVisibleArea, readVisibleArea } from './visible-area.ts';
import { hasVisibleFocus } from './focus-input.ts';

type PointerPosition = Pick<PointerEvent, 'clientX' | 'clientY'>;

let active:
  | {
      anchor: HTMLElement;
      close: () => void;
      contains: (position: PointerPosition) => boolean;
    }
  | undefined;

export function showTooltip(
  anchor: HTMLElement,
  text: string,
  pointer: PointerPosition | null,
): void {
  const popupOpen = (): boolean =>
    anchor.hasAttribute('aria-haspopup') &&
    anchor.getAttribute('aria-expanded') === 'true';
  if (
    !anchor.isConnected ||
    popupOpen() ||
    (pointer === null
      ? !hasVisibleFocus(anchor)
      : !anchor.matches(':hover') || active?.contains(pointer)) ||
    active?.anchor === anchor
  )
    return;
  active?.close();

  const tip = document.createElement('span');
  const preferAbove = anchor.hasAttribute('data-tooltip-above');
  const disclosureTree = anchor.matches('[data-row-disclosure]')
    ? anchor.closest('[role="tree"]')
    : null;
  tip.setAttribute('role', 'tooltip');
  tip.setAttribute('aria-hidden', 'true');
  tip.className = `pointer-events-none fixed inset-auto z-70 m-0 overflow-visible bg-transparent ${disclosureTree ? 'w-max' : 'py-1'}`;
  const surface = document.createElement('span');
  surface.className =
    'block wrap-anywhere rounded-md border border-overlay-edge bg-strong px-2 py-1 text-secondary text-app shadow-raised';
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
  let tipHovered = false;

  // Use geometry so readers can hover the tooltip while clicks reach the page.
  const contains = ({ clientX, clientY }: PointerPosition): boolean => {
    if (dismissed) return false;
    const { left, right, top, bottom } = tip.getBoundingClientRect();
    return (
      clientX >= left && clientX < right && clientY >= top && clientY < bottom
    );
  };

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
    const size = tip.getBoundingClientRect();
    const position = placeOverlay({
      anchor: rect,
      overlay: size,
      screen,
      align: preferAbove ? 'end' : 'start',
    });
    const above = rect.top - size.height - overlayGap;
    const top =
      preferAbove && above >= screen.top + overlayMargin
        ? above
        : position.top + (position.above ? overlayGap : -overlayGap);
    tip.style.top = `${String(top)}px`;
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
  active = { anchor, close, contains };
  observe.observe(document.body, { childList: true, subtree: true });
  observe.observe(anchor, {
    attributes: true,
    attributeFilter: ['aria-expanded'],
  });
  const closeOutside = (): void => {
    window.clearTimeout(timer);
    timer = window.setTimeout(() => {
      if (!anchor.matches(':hover') && !hasVisibleFocus(anchor) && !tipHovered)
        close();
    }, 120);
  };
  anchor.addEventListener('pointerleave', closeOutside, { signal });
  anchor.addEventListener('blur', closeOutside, { signal });
  const setTipHovered = (hovered: boolean): void => {
    if (tipHovered && !hovered) closeOutside();
    tipHovered = hovered;
  };
  window.addEventListener(
    'pointermove',
    (event) => setTipHovered(contains(event)),
    { capture: true, passive: true, signal },
  );
  document.addEventListener('pointerleave', () => setTipHovered(false), {
    signal,
  });
  window.addEventListener('click', close, { capture: true, signal });
  if (pointer === null)
    window.addEventListener('pointerdown', close, { capture: true, signal });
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
      tipHovered = false;
      tip.remove();
      releaseEscape();
      closeOutside();
    },
    { capture: true, signal },
  );
  place();
}
