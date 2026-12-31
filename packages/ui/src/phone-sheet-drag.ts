import { panelMotion, shiftOf } from './motion.ts';
import { isZoomed } from './visible-area.ts';

/**
 * A sheet that is still open this long after it asked to close stays open, such
 * as the sheet of a link that is not copied, so it goes back to its place.
 */
const closeTime = 300;

/** A finger moves the sheet above its place by this part of its own way. */
const upwardResistance = 3;

type Drag = {
  id: number;
  /** The way that the sheet was from its place when the finger took it. */
  from: number;
  x: number;
  y: number;
  lastY: number;
  time: number;
  speed: number;
  active: boolean;
  header: boolean;
};

const everyText = { childList: true, characterData: true, subtree: true };
const fields = 'input,textarea,select,[contenteditable="true"]';

function typesIn(panel: HTMLElement): boolean {
  const active = document.activeElement;
  return active?.matches(fields) === true && panel.contains(active);
}

/** Where a sheet starts to move, and the opacity of its scrim there. */
type SheetStart = { readonly y: number; readonly shade: number };

function shadeAt(y: number, panel: HTMLElement): number {
  return Math.max(0, 1 - Math.max(0, y) / panel.offsetHeight);
}

function startOf(
  panel: HTMLElement,
  before: { readonly top: number; readonly shade: number } | undefined,
): SheetStart {
  if (before === undefined) return { y: panel.offsetHeight, shade: 0 };
  const { top } = panel.getBoundingClientRect();
  return { y: before.top - top, shade: before.shade };
}

const sliding = (from: number, to: number): Keyframe[] =>
  [from, to].map((way) => ({ transform: `translateY(${way}px)` }));

/**
 * The movement of a sheet that takes the place of a higher one. Space below its
 * content keeps the top edge there, so the page does not show below the sheet.
 */
function shrinking(panel: HTMLElement, from: number): Keyframe[] {
  const height = panel.offsetHeight;
  return [-from, 0].map((space) => ({
    paddingBottom: `${space}px`,
    maxHeight: `${height + space}px`,
  }));
}

/** How far a finger moves to bring the sheet to the place where it is. */
function wayTo(panel: HTMLElement): number {
  const { m42 } = shiftOf(panel);
  return m42 < 0 ? m42 * upwardResistance : m42;
}

/** Shares the gestures of one finger between the browser and the sheet. */
function touchOf(panel: HTMLElement) {
  const prior = new Map<HTMLElement, string>();
  const scrollers = () =>
    [...panel.querySelectorAll<HTMLElement>('*')].filter(
      (e) =>
        e.clientHeight > 0 &&
        e.clientWidth > 0 &&
        /auto|scroll/.test(getComputedStyle(e).overflowY),
    );
  const overflows = (e: HTMLElement) => e.scrollHeight > e.clientHeight;
  const atTop = () => scrollers().every((e) => e.scrollTop <= 0);
  /** Whether a finger here moves the sheet. A long description scrolls. */
  const grips = (target: Element) => {
    const grip = target.closest('[data-sheet-drag]');
    return (
      grip !== null &&
      !scrollers().some(
        (e) => grip.contains(e) && e.contains(target) && overflows(e),
      )
    );
  };
  const act = (e: HTMLElement, action: string) => {
    if (!prior.has(e)) prior.set(e, e.style.touchAction);
    e.style.touchAction = action;
  };
  const share = () => {
    const zoomed = isZoomed();
    const free = !typesIn(panel) && atTop();
    const action = free ? 'pan-x pan-down pinch-zoom' : 'pan-y pinch-zoom';
    for (const e of scrollers()) {
      // The browser reads `touch-action` only up to the nearest box that can
      // scroll, so a box in the grip with nothing to scroll repeats the grip.
      const grip = overflows(e) ? null : e.closest('[data-sheet-drag]');
      act(e, zoomed ? 'auto' : grip ? 'pan-x pinch-zoom' : action);
    }
    for (const e of panel.querySelectorAll<HTMLElement>('[data-sheet-drag]'))
      act(e, zoomed ? 'auto' : '');
  };
  const restore = () => {
    for (const [e, action] of prior) e.style.touchAction = action;
  };
  return { atTop, grips, share, restore };
}

/**
 * Direct manipulation and lifecycle motion for the shared phone sheet.
 *
 * `before` is the sheet that this one takes the place of. This one then starts
 * with the same top edge and scrim, and moves only by the difference in height.
 */
export function followPhoneSheetDrag(
  root: HTMLElement,
  panel: HTMLElement,
  close: () => void,
  before?: { readonly top: number; readonly shade: number },
): () => void {
  const scrim = root.querySelector<HTMLElement>('[data-sheet-scrim]');
  if (!scrim) return () => {};
  const reduced = window.matchMedia('(prefers-reduced-motion: reduce)');
  let animations: Animation[] = [];
  let stopped = false;
  let closing = false;
  let refused: ReturnType<typeof setTimeout> | undefined;
  let suppressClick = false;
  let y = 0;
  let drag: Drag | null = null;
  const focused = () => typesIn(panel);
  const touch = touchOf(panel);
  const paint = (next: number) => {
    y = next;
    panel.style.transform = `translateY(${next}px)`;
    scrim.style.opacity = String(shadeAt(next, panel));
  };
  const cancelAnimations = () => {
    clearTimeout(refused);
    for (const a of animations) a.cancel();
    animations = [];
  };
  const settle = (dismiss: boolean, start?: SheetStart) => {
    cancelAnimations();
    if (reduced.matches || typeof panel.animate !== 'function') {
      paint(0);
      if (dismiss) close();
      return;
    }
    closing = dismiss;
    const from = start ?? { y, shade: shadeAt(y, panel) };
    const to = dismiss ? panel.offsetHeight : 0;
    paint(to);
    const timing = panelMotion(panel);
    animations.push(
      panel.animate(
        start && from.y < 0 ? shrinking(panel, from.y) : sliding(from.y, to),
        timing,
      ),
      scrim.animate(
        [{ opacity: from.shade }, { opacity: dismiss ? 0 : 1 }],
        timing,
      ),
    );
    void Promise.all(animations.map((a) => a.finished))
      .then(() => {
        closing = false;
        if (stopped || !dismiss) return;
        refused = setTimeout(() => settle(false), closeTime);
        close();
      })
      .catch(() => {});
  };
  const down = (event: PointerEvent) => {
    if (event.isPrimary) suppressClick = false;
    if (
      !event.isPrimary ||
      event.pointerType === 'mouse' ||
      closing ||
      isZoomed() ||
      !(event.target instanceof Element)
    )
      return;
    if (event.target.closest('[data-notes-dialog-root]') !== root) return;
    // A control with a drag of its own, such as the colour picker.
    if (event.target.closest('[data-own-drag]') !== null) return;
    const header = touch.grips(event.target);
    if (
      !header &&
      (focused() || !touch.atTop() || event.target.closest(fields))
    )
      return;
    drag = {
      id: event.pointerId,
      from: 0,
      x: event.clientX,
      y: event.clientY,
      lastY: event.clientY,
      time: event.timeStamp,
      speed: 0,
      active: false,
      header,
    };
  };
  const move = (event: PointerEvent) => {
    const d = drag;
    if (!d || d.id !== event.pointerId) return;
    const dx = event.clientX - d.x,
      dy = event.clientY - d.y;
    if (!d.active) {
      if (Math.max(Math.abs(dx), Math.abs(dy)) < 6) return;
      if (Math.abs(dx) >= Math.abs(dy) || (!d.header && dy <= 0)) {
        drag = null;
        return;
      }
      d.active = true;
      suppressClick = true;
      d.from = wayTo(panel);
      cancelAnimations();
      panel.setPointerCapture(event.pointerId);
    }
    event.preventDefault();
    const elapsed = event.timeStamp - d.time;
    if (elapsed > 0) d.speed = (event.clientY - d.lastY) / elapsed;
    d.lastY = event.clientY;
    d.time = event.timeStamp;
    const next = d.from + dy;
    paint(next >= 0 ? next : Math.max(-24, next / upwardResistance));
  };
  const finish = (event: PointerEvent) => {
    const d = drag;
    if (!d || d.id !== event.pointerId) return;
    drag = null;
    if (!d.active) return;
    if (panel.hasPointerCapture(d.id)) panel.releasePointerCapture(d.id);
    const fresh = event.timeStamp - d.time < 100;
    settle(
      event.type !== 'pointercancel' &&
        event.clientY > d.y &&
        (y > panel.offsetHeight * 0.25 || (y > 0 && fresh && d.speed > 0.5)),
    );
  };
  const click = (event: MouseEvent) => {
    if (suppressClick && event.detail !== 0) {
      event.preventDefault();
      event.stopPropagation();
      suppressClick = false;
    }
  };
  const scrolling = () => {
    if (!stopped) touch.share();
  };
  const focusChanged = () => queueMicrotask(scrolling);
  panel.dataset.sheetReady = '';
  panel.style.transition = 'none';
  scrolling();
  settle(false, startOf(panel, before));
  panel.addEventListener('pointerdown', down);
  panel.addEventListener('pointermove', move, { passive: false });
  panel.addEventListener('pointerup', finish);
  panel.addEventListener('pointercancel', finish);
  panel.addEventListener('click', click, true);
  panel.addEventListener('scroll', scrolling, true);
  panel.addEventListener('focusin', focusChanged);
  panel.addEventListener('focusout', focusChanged);
  window.visualViewport?.addEventListener('resize', scrolling);
  const observer = new MutationObserver(scrolling);
  observer.observe(panel, everyText);
  return () => {
    stopped = true;
    cancelAnimations();
    observer.disconnect();
    window.visualViewport?.removeEventListener('resize', scrolling);
    panel.removeEventListener('pointerdown', down);
    panel.removeEventListener('pointermove', move);
    panel.removeEventListener('pointerup', finish);
    panel.removeEventListener('pointercancel', finish);
    panel.removeEventListener('click', click, true);
    panel.removeEventListener('scroll', scrolling, true);
    panel.removeEventListener('focusin', focusChanged);
    panel.removeEventListener('focusout', focusChanged);
    touch.restore();
    delete panel.dataset.sheetReady;
    panel.style.transform = '';
    panel.style.transition = '';
    scrim.style.opacity = '';
  };
}
