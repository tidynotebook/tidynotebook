/** Direct horizontal close gesture for the phone navigation drawer. */
import { isZoomed, panelMotion } from '@tidynotebook/ui';

type Drag = {
  id: number;
  /** Where the panel was when the finger took it. */
  from: number;
  x: number;
  y: number;
  last: number;
  time: number;
  speed: number;
  active: boolean;
};

/** Whether a press can start a drag. A field keeps its own gestures. */
function canDrag(e: PointerEvent): boolean {
  return (
    e.isPrimary &&
    e.pointerType !== 'mouse' &&
    !isZoomed() &&
    e.target instanceof Element &&
    !e.target.closest('input,textarea,select,[contenteditable="true"]')
  );
}

/**
 * Leaves a swipe to the side to the drawer, unless the page is zoomed. A browser
 * reads `touch-action` only up to the nearest box that scrolls, so the box of
 * the tree needs the rule too.
 */
function leaveSwipes(panel: HTMLElement, signal: AbortSignal): void {
  const boxes = [
    panel,
    ...panel.querySelectorAll<HTMLElement>('.ui-drawer-scroll'),
  ];
  const act = () => {
    const taken = !signal.aborted && !isZoomed();
    for (const { style } of boxes)
      style.touchAction = taken ? 'pan-y pinch-zoom' : '';
  };
  act();
  window.visualViewport?.addEventListener('resize', act, { signal });
  signal.addEventListener('abort', act);
}

export function followDrawerDrag(
  panel: HTMLElement,
  scrim: HTMLElement,
  close: () => void,
): () => void {
  const reduced = matchMedia('(prefers-reduced-motion: reduce)');
  let drag: Drag | null = null;
  let x = 0;
  let closing = false;
  let suppressClick = false;
  let animations: Animation[] = [];
  const panelTransition = panel.style.transition;
  const scrimTransition = scrim.style.transition;
  const paint = (next: number) => {
    x = next;
    panel.style.translate = `${next}px`;
    scrim.style.opacity = String(
      Math.max(0, 1 + Math.min(0, next) / panel.offsetWidth),
    );
  };
  /** Stops the drawer, also while it opens, and tells how far it was from its place. */
  const stop = () => {
    const shown = panel.getBoundingClientRect().left;
    for (const a of animations) a.cancel();
    panel.style.transition = 'none';
    scrim.style.transition = 'none';
    panel.style.translate = '';
    return shown - panel.getBoundingClientRect().left;
  };
  const settle = (dismiss: boolean) => {
    closing = dismiss;
    const from = x,
      opacity = Math.max(0, 1 + Math.min(0, x) / panel.offsetWidth);
    paint(dismiss ? -panel.offsetWidth : 0);
    const finish = () => {
      if (dismiss) close();
      else {
        panel.style.translate = '';
        panel.style.transition = panelTransition;
        scrim.style.opacity = '';
        scrim.style.transition = scrimTransition;
      }
    };
    if (reduced.matches) {
      finish();
      return;
    }
    const timing = panelMotion(panel);
    animations = [
      panel.animate(
        [{ translate: `${from}px` }, { translate: panel.style.translate }],
        timing,
      ),
      scrim.animate([{ opacity }, { opacity: dismiss ? 0 : 1 }], timing),
    ];
    void Promise.all(animations.map((a) => a.finished))
      .then(finish)
      .catch(() => {});
  };
  const down = (e: PointerEvent) => {
    if (e.isPrimary) suppressClick = false;
    if (closing || !canDrag(e)) return;
    drag = {
      id: e.pointerId,
      from: 0,
      x: e.clientX,
      y: e.clientY,
      last: e.clientX,
      time: e.timeStamp,
      speed: 0,
      active: false,
    };
  };
  const move = (e: PointerEvent) => {
    if (!drag || drag.id !== e.pointerId) return;
    const dx = e.clientX - drag.x,
      dy = e.clientY - drag.y;
    if (!drag.active) {
      if (Math.max(Math.abs(dx), Math.abs(dy)) < 6) return;
      if (Math.abs(dy) >= Math.abs(dx) || dx >= 0) {
        drag = null;
        return;
      }
      drag.active = true;
      drag.from = stop();
      suppressClick = true;
      panel.setPointerCapture(e.pointerId);
    }
    e.preventDefault();
    if (e.timeStamp > drag.time)
      drag.speed = (drag.last - e.clientX) / (e.timeStamp - drag.time);
    drag.time = e.timeStamp;
    drag.last = e.clientX;
    paint(Math.min(0, drag.from + dx));
  };
  const finish = (e: PointerEvent) => {
    const d = drag;
    if (!d || d.id !== e.pointerId) return;
    drag = null;
    if (!d.active) return;
    if (panel.hasPointerCapture(d.id)) panel.releasePointerCapture(d.id);
    settle(
      e.type !== 'pointercancel' &&
        e.clientX < d.x &&
        (-x > panel.offsetWidth * 0.25 ||
          (x < 0 && e.timeStamp - d.time < 100 && d.speed > 0.5)),
    );
  };
  /** After a long press the finger belongs to the menu that it opened. */
  const menu = () => {
    if (!drag?.active) drag = null;
  };
  const click = (e: MouseEvent) => {
    if (suppressClick && e.detail) {
      e.preventDefault();
      e.stopPropagation();
      suppressClick = false;
    }
  };
  panel.dataset.drawerReady = '';
  const listeners = new AbortController();
  const { signal } = listeners;
  leaveSwipes(panel, signal);
  panel.addEventListener('pointerdown', down, { signal });
  panel.addEventListener('pointermove', move, { passive: false, signal });
  panel.addEventListener('pointerup', finish, { signal });
  panel.addEventListener('pointercancel', finish, { signal });
  panel.addEventListener('contextmenu', menu, { signal });
  panel.addEventListener('click', click, { capture: true, signal });
  return () => {
    if (panel.style.translate) {
      // The drawer can close, as on Escape, while a finger or an animation has
      // it. Its own transition then starts from the place where it is.
      panel.style.visibility = 'visible';
      paint(panel.getBoundingClientRect().left);
      for (const a of animations) a.cancel();
      panel.getBoundingClientRect();
      panel.style.visibility = '';
    }
    listeners.abort();
    delete panel.dataset.drawerReady;
    panel.style.translate = '';
    panel.style.transition = panelTransition;
    scrim.style.opacity = '';
    scrim.style.transition = scrimTransition;
  };
}
