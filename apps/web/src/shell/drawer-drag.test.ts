import assert from 'node:assert/strict';
import test from 'node:test';
import { Window } from 'happy-dom';
import { followDrawerDrag } from './drawer-drag.ts';

const page = new Window();
/** Where the browser shows the panel, also in the middle of a movement. */
let shown = 0;
Object.assign(globalThis, {
  window: page,
  document: page.document,
  Element: page.Element,
  Event: page.Event,
  MutationObserver: page.MutationObserver,
  matchMedia: () => ({ matches: false }),
  getComputedStyle: () => ({ getPropertyValue: () => '' }),
});
Object.assign(page, { matchMedia });

/** An open drawer of 300 px, with movements that end only when the test says. */
function openDrawer() {
  const panel = document.createElement('div');
  const scrim = document.createElement('div');
  let cancelled = 0;
  /** The styles that the browser read last, where a transition starts. */
  let drawn = {};
  const ends: (() => void)[] = [];
  const animate = () => {
    const { promise, resolve, reject } = Promise.withResolvers<void>();
    ends.push(resolve);
    return {
      finished: promise,
      cancel: () => {
        cancelled += 1;
        reject(new DOMException('The animation was cancelled.', 'AbortError'));
      },
    };
  };
  Object.assign(scrim, { animate });
  Object.assign(panel, {
    animate,
    setPointerCapture: () => {},
    hasPointerCapture: () => false,
    getBoundingClientRect: () => {
      const { transition, translate } = panel.style;
      drawn = { transition, translate };
      const isStill = transition === 'none' && !translate;
      return { left: isStill ? 0 : shown };
    },
  });
  Object.defineProperty(panel, 'offsetWidth', { value: 300 });
  let closed = 0;
  panel.style.transition = 'translate 1s';
  const stop = followDrawerDrag(panel, scrim, () => {
    closed += 1;
  });
  let time = 0;
  /** Drags by steps of 200 ms, so the speed closes nothing. */
  const drag = (...way: number[]) => gesture(way);
  const gesture = (way: number[], menu = false) => {
    const at = (type: string, x: number) => {
      const event = new Event(type, { bubbles: true, cancelable: true });
      time += 200;
      Object.defineProperties(event, {
        timeStamp: { value: time },
        isPrimary: { value: true },
        pointerId: { value: 1 },
        pointerType: { value: 'touch' },
        clientX: { value: x },
        clientY: { value: 0 },
      });
      panel.dispatchEvent(event);
    };
    at('pointerdown', 0);
    if (menu) at('contextmenu', 0);
    for (const x of way) at('pointermove', x);
    return { end: () => at('pointerup', way.at(-1) ?? 0) };
  };
  const end = async () => {
    for (const resolve of ends.splice(0)) resolve();
    await new Promise((resolve) => setTimeout(resolve));
  };
  return {
    panel,
    stop,
    drawn: () => drawn,
    drag,
    dragAfterMenu: (...way: number[]) => gesture(way, true),
    end,
    closed: () => closed,
    cancelled: () => cancelled,
  };
}

await test('a second drag takes the drawer from the place where it is', async () => {
  const drawer = openDrawer();
  shown = 0;
  drawer.drag(-10, -30).end();
  shown = -20;
  const second = drawer.drag(-10, -80);
  assert.equal(drawer.panel.style.translate, '-100px');
  assert.equal(drawer.cancelled(), 2);
  second.end();
  await drawer.end();
  assert.equal(drawer.closed(), 1);
});

await test('a drawer that closes takes no new drag', async () => {
  const drawer = openDrawer();
  shown = 0;
  drawer.drag(-10, -200).end();
  drawer.drag(-10, -20).end();
  assert.equal(drawer.panel.style.translate, '-300px');
  await drawer.end();
  assert.equal(drawer.closed(), 1);
});

await test('a drawer that a finger moves back stays open', async () => {
  const drawer = openDrawer();
  shown = -200;
  drawer.drag(-10, 20).end();
  assert.equal(drawer.panel.style.translate, '0px');
  await drawer.end();
  assert.equal(drawer.closed(), 0);
});

await test('a drag stops a drawer that opens and gives its movement back', async () => {
  const drawer = openDrawer();
  shown = -120;
  const drag = drawer.drag(-10, -20);
  assert.equal(drawer.panel.style.translate, '-140px');
  assert.equal(drawer.panel.style.transition, 'none');
  drag.end();
  await drawer.end();
  assert.equal(drawer.closed(), 1);

  const other = openDrawer();
  shown = -40;
  other.drag(-10, -20).end();
  await other.end();
  assert.equal(other.closed(), 0);
  assert.equal(other.panel.style.translate, '');
  assert.equal(other.panel.style.transition, 'translate 1s');
});

await test('a drawer that closes under a finger moves on from its place', () => {
  const drawer = openDrawer();
  shown = 0;
  drawer.drag(-10, -100);
  shown = -100;
  drawer.stop();
  assert.deepEqual(drawer.drawn(), { transition: 'none', translate: '-100px' });
  assert.equal(drawer.panel.style.translate, '');
  assert.equal(drawer.panel.style.visibility, '');
  assert.equal(drawer.panel.style.transition, 'translate 1s');
});

await test('a drawer that closes while it goes back moves on from its place', () => {
  const drawer = openDrawer();
  shown = 0;
  drawer.drag(-10, -40).end();
  shown = -25;
  drawer.stop();
  assert.deepEqual(drawer.drawn(), { transition: 'none', translate: '-25px' });
  assert.equal(drawer.cancelled(), 2);
  assert.equal(drawer.panel.style.transition, 'translate 1s');
});

await test('a swipe that closes the drawer gives its movement back', async () => {
  const drawer = openDrawer();
  shown = 0;
  drawer.drag(-10, -200).end();
  await drawer.end();
  shown = -300;
  drawer.stop();
  assert.deepEqual(drawer.drawn(), { transition: 'none', translate: '-300px' });
  assert.equal(drawer.panel.style.translate, '');
  assert.equal(drawer.panel.style.transition, 'translate 1s');
});

await test('a finger that opened a menu with a long press moves no drawer', () => {
  const drawer = openDrawer();
  shown = 0;
  drawer.dragAfterMenu(-10, -200).end();
  assert.equal(drawer.panel.style.translate, '');
});
