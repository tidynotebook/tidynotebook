import assert from 'node:assert/strict';
import test from 'node:test';
import { Window } from 'happy-dom';
import { followPhoneSheetDrag } from './phone-sheet-drag.ts';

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
  DOMMatrixReadOnly: class {
    m41 = shown;
    m42 = shown;
  },
  getComputedStyle: (element: HTMLElement) => ({
    overflowY: element.style.overflowY || 'visible',
    transform: '',
    getPropertyValue: () => '',
  }),
});
const visualViewport = Object.assign(document.createElement('i'), { scale: 1 });
Object.assign(page, { matchMedia, visualViewport });

/** An open sheet of 400 px, with movements that end only when the test says. */
function openSheet({
  leaves = false,
  before,
}: {
  leaves?: boolean;
  before?: { readonly top: number; readonly shade: number };
} = {}) {
  const root = document.createElement('div');
  root.dataset.notesDialogRoot = '';
  root.innerHTML =
    '<div data-sheet-scrim></div><div><header data-sheet-drag><p></p></header></div>';
  document.body.replaceChildren(root);
  const [scrim, panel] = root.querySelectorAll<HTMLElement>(':scope > div');
  assert.ok(scrim && panel);
  let cancelled = 0;
  const ends: (() => void)[] = [];
  const starts: unknown[] = [];
  const animate = ([start]: Keyframe[]) => {
    starts.push(start);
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
  });
  Object.defineProperty(panel, 'offsetHeight', { value: 400 });
  let closed = 0;
  const stop = followPhoneSheetDrag(
    root,
    panel,
    () => {
      closed += 1;
      if (leaves) stop();
    },
    before,
  );
  const handle = panel.querySelector('p');
  let time = 0;
  /** Drags the handle by steps of 200 ms, so the speed closes nothing. */
  const drag = (...way: number[]) => {
    const at = (type: string, y: number) => {
      const event = new Event(type, { bubbles: true, cancelable: true });
      time += 200;
      Object.defineProperties(event, {
        timeStamp: { value: time },
        isPrimary: { value: true },
        pointerId: { value: 1 },
        pointerType: { value: 'touch' },
        clientX: { value: 0 },
        clientY: { value: y },
      });
      handle?.dispatchEvent(event);
    };
    at('pointerdown', 0);
    for (const y of way) at('pointermove', y);
    return { end: () => at('pointerup', way.at(-1) ?? 0) };
  };
  const end = async () => {
    for (const resolve of ends.splice(0)) resolve();
    await new Promise((resolve) => setImmediate(resolve));
  };
  return {
    panel,
    starts,
    drag,
    end,
    closed: () => closed,
    cancelled: () => cancelled,
  };
}

await test('a sheet starts at the top edge of the one that it takes the place of', () => {
  assert.deepEqual(openSheet().starts, [
    { transform: 'translateY(400px)' },
    { opacity: 0 },
  ]);
  assert.deepEqual(openSheet({ before: { top: 120, shade: 1 } }).starts, [
    { transform: 'translateY(120px)' },
    { opacity: 1 },
  ]);
});

await test('a lower sheet keeps the top edge of the higher one and covers the page below it', () => {
  assert.deepEqual(openSheet({ before: { top: -80, shade: 1 } }).starts, [
    { paddingBottom: '80px', maxHeight: '480px' },
    { opacity: 1 },
  ]);
});

await test('a drag takes a sheet that moves from the place where it is', async () => {
  const sheet = openSheet();
  shown = 60;
  const drag = sheet.drag(10, 80);
  assert.equal(sheet.panel.style.transform, 'translateY(140px)');
  assert.equal(sheet.cancelled(), 2);
  drag.end();
  await sheet.end();
  assert.equal(sheet.closed(), 1);
});

await test('a sheet that a finger moves up during its opening stays open', async () => {
  const sheet = openSheet();
  shown = 300;
  sheet.drag(-10, -40).end();
  assert.equal(sheet.panel.style.transform, 'translateY(0px)');
  await sheet.end();
  assert.equal(sheet.closed(), 0);
});

await test('a sheet stays in its place while a finger drags a colour', () => {
  const sheet = openSheet();
  shown = 0;
  const header = sheet.panel.querySelector('header');
  header?.removeAttribute('data-sheet-drag');
  header?.setAttribute('data-own-drag', '');
  sheet.drag(10, 200).end();
  assert.equal(sheet.panel.style.transform, 'translateY(0px)');
});

await test('a sheet that closes takes no new drag', async () => {
  const sheet = openSheet();
  shown = 0;
  sheet.drag(10, 200).end();
  sheet.drag(10, 20).end();
  assert.equal(sheet.panel.style.transform, 'translateY(400px)');
  await sheet.end();
  assert.equal(sheet.closed(), 1);
});

await test('a sheet that refuses to close goes back and takes a new drag', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const sheet = openSheet();
  shown = 0;
  sheet.drag(10, 200).end();
  await sheet.end();
  assert.equal(sheet.closed(), 1);
  assert.equal(sheet.panel.style.transform, 'translateY(400px)');
  t.mock.timers.tick(300);
  assert.equal(sheet.panel.style.transform, 'translateY(0px)');
  sheet.drag(10, 40);
  assert.equal(sheet.panel.style.transform, 'translateY(40px)');
});

await test('a drag takes a sheet that returns from above without a jump', () => {
  const sheet = openSheet();
  shown = -18;
  sheet.drag(-6);
  assert.equal(sheet.panel.style.transform, 'translateY(-20px)');
});

await test('a drag that comes before a refused sheet goes back keeps the sheet', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const sheet = openSheet();
  shown = 0;
  sheet.drag(10, 200).end();
  await sheet.end();
  shown = 400;
  sheet.drag(-10, -100);
  t.mock.timers.tick(300);
  assert.equal(sheet.panel.style.transform, 'translateY(300px)');
});

await test('a sheet that leaves the page when it closes does not move again', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const sheet = openSheet({ leaves: true });
  shown = 0;
  sheet.drag(10, 200).end();
  await sheet.end();
  t.mock.timers.tick(300);
  assert.equal(sheet.closed(), 1);
  assert.equal(sheet.panel.style.transform, '');
});

await test('a sheet leaves one finger to the browser on a zoomed page', () => {
  const sheet = openSheet();
  const handle = sheet.panel.querySelector('header');
  shown = 0;
  visualViewport.scale = 2;
  visualViewport.dispatchEvent(new Event('resize'));
  assert.equal(handle?.style.touchAction, 'auto');
  sheet.drag(10, 200).end();
  assert.equal(sheet.panel.style.transform, 'translateY(0px)');
  visualViewport.scale = 1;
  visualViewport.dispatchEvent(new Event('resize'));
  assert.equal(handle?.style.touchAction, '');
  sheet.drag(10, 40);
  assert.equal(sheet.panel.style.transform, 'translateY(40px)');
});

for (const [name, height, moved] of [
  ['long', 200, ''],
  ['short', 40, 'translateY(80px)'],
] as const)
  await test(`a finger on a ${name} description ${moved ? 'moves the sheet' : 'scrolls the description'}`, () => {
    const sheet = openSheet();
    const text = sheet.panel.querySelector('p');
    assert.ok(text);
    text.style.overflowY = 'auto';
    text.scrollTop = 10;
    Object.defineProperties(text, {
      clientHeight: { value: 40 },
      clientWidth: { value: 40 },
      scrollHeight: { value: height },
    });
    shown = 0;
    sheet.panel.style.transform = '';
    visualViewport.dispatchEvent(new Event('resize'));
    assert.equal(
      text.style.touchAction,
      moved ? 'pan-x pinch-zoom' : 'pan-y pinch-zoom',
    );
    sheet.drag(80);
    assert.equal(sheet.panel.style.transform, moved);
  });

await test('a description that grows in its place scrolls', async () => {
  const sheet = openSheet();
  const text = sheet.panel.querySelector('p');
  assert.ok(text);
  text.append('Short');
  text.style.overflowY = 'auto';
  let height = 40;
  Object.defineProperties(text, {
    clientHeight: { value: 40 },
    clientWidth: { value: 40 },
    scrollHeight: { get: () => height },
  });
  await new Promise((done) => setTimeout(done, 20));
  assert.equal(text.style.touchAction, 'pan-x pinch-zoom');
  height = 200;
  const words = text.lastChild;
  assert.ok(words);
  words.nodeValue = 'A long text';
  await new Promise((done) => setTimeout(done, 20));
  assert.equal(text.style.touchAction, 'pan-x pan-down pinch-zoom');
});
