import assert from 'node:assert/strict';
import test from 'node:test';
import { Window } from 'happy-dom';
import { heldDialogTop, holdDialogTop } from './dialog-top.ts';

await test('a panel goes up only by the part that does not fit', () => {
  assert.equal(heldDialogTop(300, 500), 300);
  assert.equal(heldDialogTop(300, 120), 120);
  assert.equal(heldDialogTop(300, -40), 0);
});

const page = new Window();
const observed = new Set<unknown>();
let resized = () => {};
let height = 200;
class Observer {
  constructor(callback: () => void) {
    resized = () => {
      if (observed.size > 0) callback();
    };
  }
  observe(element: unknown) {
    observed.add(element);
  }
  disconnect() {
    observed.clear();
  }
}
Object.assign(globalThis, {
  window: page,
  document: page.document,
  getComputedStyle: () => ({
    paddingTop: '24px',
    paddingBottom: '24px',
    height: `${String(height)}px`,
  }),
  ResizeObserver: Observer,
});

/** A scrim of 800 px with a padding of 24 px, and a panel of 200 px. */
function openDialog(before?: number) {
  const root = document.createElement('div');
  const panel = document.createElement('div');
  height = 200;
  Object.defineProperty(root, 'clientHeight', { value: 800 });
  observed.clear();
  const stop = holdDialogTop(root, panel, before);
  return {
    root,
    panel,
    stop,
    grow: (next: number) => {
      height = next;
      resized();
    },
  };
}

const press = (root: HTMLElement, type: string) => {
  const event = document.createEvent('Event');
  event.initEvent(type);
  root.dispatchEvent(event);
};

await test('a dialog is centred until a person uses it, and then holds its top', () => {
  const { root, panel, stop, grow } = openDialog();
  grow(300);
  assert.equal(panel.style.marginTop, '');
  press(root, 'keydown');
  assert.equal(panel.style.marginTop, '226px');
  // Without this the scrim still centres the panel.
  assert.equal(panel.style.alignSelf, 'flex-start');
  grow(324.5);
  press(root, 'keydown');
  press(root, 'pointerdown');
  assert.equal(panel.style.marginTop, '226px');
  grow(700);
  assert.equal(panel.style.marginTop, '52px');
  grow(300);
  assert.equal(panel.style.marginTop, '226px');
  stop();
  assert.equal(panel.style.marginTop, '');
  press(root, 'keydown');
  press(root, 'pointerdown');
  resized();
  assert.equal(panel.style.marginTop, '');
});

await test('a dialog keeps the top of the one that it takes the place of', () => {
  const { panel, grow } = openDialog(320);
  assert.equal(panel.style.marginTop, '296px');
  grow(500);
  assert.equal(panel.style.marginTop, '252px');
  page.dispatchEvent(new page.Event('resize'));
  assert.equal(panel.style.marginTop, '');
});

await test('a dialog keeps a part of a pixel at the first press', () => {
  const { root, panel, grow } = openDialog();
  grow(300.5);
  press(root, 'keydown');
  assert.equal(panel.style.marginTop, '225.75px');
});

await test('a new size of the window centres the dialog again', () => {
  const { root, panel } = openDialog();
  press(root, 'pointerdown');
  assert.equal(panel.style.marginTop, '276px');
  page.dispatchEvent(new page.Event('resize'));
  assert.equal(panel.style.marginTop, '');
  assert.equal(panel.style.alignSelf, '');
});

await test('a dialog stays centred where the browser has no ResizeObserver', () => {
  Reflect.deleteProperty(globalThis, 'ResizeObserver');
  const { root, panel, stop } = openDialog();
  press(root, 'pointerdown');
  assert.equal(panel.style.marginTop, '');
  assert.doesNotThrow(stop);
  Object.assign(globalThis, { ResizeObserver: Observer });
});
