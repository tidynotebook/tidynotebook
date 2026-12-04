import { overlaySpace } from './overlay-position.ts';
import { readVisibleArea } from './visible-area.ts';

const selector = '[data-tooltip]';
const delay = 450;
const inactive = '[inert], :disabled, [aria-haspopup][aria-expanded="true"]';

type Point = Pick<PointerEvent, 'clientX' | 'clientY'>;

function controlAt(target: EventTarget | null): HTMLElement | null {
  const anchor = target instanceof Element ? target.closest(selector) : null;
  return anchor instanceof HTMLElement ? anchor : null;
}

function contains(rect: DOMRect, { clientX, clientY }: Point): boolean {
  return (
    clientX >= rect.left &&
    clientX < rect.right &&
    clientY >= rect.top &&
    clientY < rect.bottom
  );
}

function makeTooltip(anchor: HTMLElement, text: string, rect: DOMRect) {
  const space = overlaySpace(readVisibleArea());
  if (rect.bottom <= space.top || rect.top >= space.bottom) return null;
  const tip = document.createElement('span');
  tip.setAttribute('role', 'tooltip');
  tip.setAttribute('aria-hidden', 'true');
  tip.className =
    'pointer-events-none fixed inset-auto z-70 m-0 w-max max-w-xs overflow-visible bg-transparent py-1';
  const surface = document.createElement('span');
  surface.className =
    'block wrap-anywhere rounded-md border border-overlay-edge bg-strong px-2 py-1 text-secondary text-app shadow-raised';
  surface.style.maxWidth = `${String(space.right - space.left)}px`;
  surface.textContent = text;
  tip.append(surface);
  (anchor.closest('[data-notes-dialog-root]') ?? document.body).append(tip);
  if (typeof tip.showPopover === 'function') {
    tip.popover = 'manual';
    tip.showPopover();
  }
  const { width, height } = tip.getBoundingClientRect();
  const above = rect.top - height;
  const top = above >= space.top ? above : rect.bottom;
  if (top + height > space.bottom) {
    tip.remove();
    return null;
  }
  const center = rect.left + (rect.width - width) / 2;
  tip.style.left = `${String(Math.max(space.left, Math.min(center, space.right - width)))}px`;
  tip.style.top = `${String(top)}px`;
  return tip;
}

/** Show the text a control supplies through data-tooltip. */
export function installTooltips(): () => void {
  const events = new window.AbortController();
  const { signal } = events;
  let pointer: Point | null = null;
  let keyboardNavigation = false;
  let navigationTimer = 0;
  let frame = 0;
  let tip: HTMLElement | null = null;
  let anchor: HTMLElement | null = null;
  let pointerIntent = false;

  function close(): void {
    window.cancelAnimationFrame(frame);
    tip?.remove();
    tip = null;
    anchor = null;
  }

  function reset(): void {
    close();
    pointer = null;
    keyboardNavigation = false;
  }

  function start(control: HTMLElement, byPointer: boolean): void {
    if (anchor === control) return;
    close();
    const text = control.dataset['tooltip']?.trim() ?? '';
    if (!text || control.closest(inactive)) return;
    anchor = control;
    pointerIntent = byPointer;
    const initial = control.getBoundingClientRect();
    const deadline = window.performance.now() + delay;
    function check(now: number): void {
      const rect = control.getBoundingClientRect();
      if (
        !control.isConnected ||
        !document.hasFocus() ||
        control.closest(inactive) ||
        control.dataset['tooltip']?.trim() !== text ||
        rect.top !== initial.top ||
        rect.left !== initial.left ||
        rect.width !== initial.width ||
        rect.height !== initial.height ||
        (byPointer
          ? pointer === null ||
            (!control.contains(
              document.elementFromPoint(pointer.clientX, pointer.clientY),
            ) &&
              !(tip && contains(tip.getBoundingClientRect(), pointer)))
          : document.activeElement !== control)
      ) {
        close();
        return;
      }
      if (!tip && now >= deadline) {
        if (
          control.innerText?.trim() !== text ||
          control.scrollWidth > control.clientWidth ||
          control.scrollHeight > control.clientHeight
        )
          tip = makeTooltip(control, text, rect);
        if (!tip) {
          close();
          return;
        }
      }
      frame = window.requestAnimationFrame(check);
    }
    frame = window.requestAnimationFrame(check);
  }

  document.addEventListener(
    'pointermove',
    (event) => {
      if (
        event.pointerType === 'touch' ||
        (event.clientX === pointer?.clientX &&
          event.clientY === pointer.clientY)
      )
        return;
      pointer = event;
      // The transparent padding bridges the gap without intercepting clicks.
      if (tip && contains(tip.getBoundingClientRect(), event)) return;
      const control = controlAt(event.target);
      if (control) start(control, true);
      else if (pointerIntent) close();
    },
    { passive: true, capture: true, signal },
  );
  document.documentElement.addEventListener(
    'pointerleave',
    () => {
      pointer = null;
      if (pointerIntent) close();
    },
    { signal },
  );
  window.addEventListener(
    'keydown',
    (event) => {
      keyboardNavigation =
        !event.isComposing &&
        !event.altKey &&
        !event.ctrlKey &&
        !event.metaKey &&
        /^(Tab|Arrow(Up|Down|Left|Right)|Home|End|Page(Up|Down))$/.test(
          event.key,
        );
      window.clearTimeout(navigationTimer);
      // Focus from this key may be set by the browser after keydown dispatch.
      if (keyboardNavigation)
        navigationTimer = window.setTimeout(() => (keyboardNavigation = false));
      if (event.key === 'Escape' && anchor) {
        if (tip && document.activeElement === anchor) {
          event.preventDefault();
          event.stopImmediatePropagation();
        }
        close();
      }
    },
    { capture: true, signal },
  );
  document.addEventListener(
    'focusin',
    (event) => {
      if (!keyboardNavigation) return;
      const control = controlAt(event.target);
      if (control && control === event.target) start(control, false);
    },
    { signal },
  );
  document.addEventListener(
    'focusout',
    () => {
      if (!pointerIntent) close();
    },
    { signal },
  );
  window.addEventListener('pointerdown', close, { capture: true, signal });
  window.addEventListener('click', close, { capture: true, signal });
  window.addEventListener('scroll', close, { capture: true, signal });
  window.addEventListener('blur', reset, { signal });
  window.addEventListener('resize', close, { signal });
  window.visualViewport?.addEventListener('resize', close, { signal });
  window.visualViewport?.addEventListener('scroll', close, { signal });
  document.addEventListener('visibilitychange', reset, { signal });

  return () => {
    events.abort();
    window.clearTimeout(navigationTimer);
    reset();
  };
}
