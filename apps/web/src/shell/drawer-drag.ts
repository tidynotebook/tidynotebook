/** Direct horizontal close gesture for the phone navigation drawer. */
import { panelMotion } from '@tidynotebook/ui';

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

export function followDrawerDrag(
  panel: HTMLElement,
  scrim: HTMLElement,
  close: () => void,
): () => void {
  const reduced = matchMedia('(prefers-reduced-motion: reduce)');
  let drag: Drag | null = null;
  let x = 0;
  let closing = false;
  let dismissed = false;
  let suppressClick = false;
  let animations: Animation[] = [];
  const panelTransition = panel.style.transition;
  const scrimTransition = scrim.style.transition;
  const paint = (next: number) => {
    x = next;
    panel.style.transform = `translateX(${next}px)`;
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
    panel.style.transform = '';
    return shown - panel.getBoundingClientRect().left;
  };
  const settle = (dismiss: boolean) => {
    closing = dismiss;
    const from = x,
      opacity = Math.max(0, 1 + Math.min(0, x) / panel.offsetWidth);
    paint(dismiss ? -panel.offsetWidth : 0);
    const finish = () => {
      if (dismiss) {
        dismissed = true;
        close();
      } else {
        panel.style.transform = '';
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
        [
          { transform: `translateX(${from}px)` },
          { transform: panel.style.transform },
        ],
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
    if (
      !e.isPrimary ||
      e.pointerType === 'mouse' ||
      closing ||
      !(e.target instanceof Element) ||
      e.target.closest('input,textarea,select,[contenteditable="true"]')
    )
      return;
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
  const click = (e: MouseEvent) => {
    if (suppressClick && e.detail) {
      e.preventDefault();
      e.stopPropagation();
      suppressClick = false;
    }
  };
  panel.dataset.drawerReady = '';
  panel.addEventListener('pointerdown', down);
  panel.addEventListener('pointermove', move, { passive: false });
  panel.addEventListener('pointerup', finish);
  panel.addEventListener('pointercancel', finish);
  panel.addEventListener('click', click, true);
  return () => {
    for (const a of animations) a.cancel();
    panel.removeEventListener('pointerdown', down);
    panel.removeEventListener('pointermove', move);
    panel.removeEventListener('pointerup', finish);
    panel.removeEventListener('pointercancel', finish);
    panel.removeEventListener('click', click, true);
    delete panel.dataset.drawerReady;
    panel.style.transform = '';
    if (dismissed) {
      // The swipe already moved the drawer off screen. Apply the closed
      // styles before restoring the transition so it does not slide twice.
      panel.getBoundingClientRect();
    }
    panel.style.transition = panelTransition;
    scrim.style.opacity = '';
    scrim.style.transition = scrimTransition;
  };
}
