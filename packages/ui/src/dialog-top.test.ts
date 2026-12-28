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
let resized = () => {};
Object.assign(globalThis, {
  window: page,
  document: page.document,
  getComputedStyle: () => ({ paddingTop: '24px', paddingBottom: '24px' }),
  ResizeObserver: class {
    constructor(callback: () => void) {
      resized = callback;
    }
    observe() {}
    disconnect() {}
  },
});

/** A scrim of 800 px with a padding of 24 px, and a panel of 200 px. */
function openDialog() {
  const root = document.createElement('div');
  const panel = document.createElement('div');
  let height = 200;
  Object.defineProperty(root, 'clientHeight', { value: 800 });
  Object.defineProperty(panel, 'offsetHeight', { get: () => height });
  const stop = holdDialogTop(root, panel);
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
  grow(324);
  assert.equal(panel.style.marginTop, '226px');
  grow(700);
  assert.equal(panel.style.marginTop, '52px');
  grow(300);
  assert.equal(panel.style.marginTop, '226px');
  stop();
  assert.equal(panel.style.marginTop, '');
});

await test('a new size of the window centres the dialog again', () => {
  const { root, panel } = openDialog();
  press(root, 'pointerdown');
  assert.equal(panel.style.marginTop, '276px');
  page.dispatchEvent(new page.Event('resize'));
  assert.equal(panel.style.marginTop, '');
  assert.equal(panel.style.alignSelf, '');
});
