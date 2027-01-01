import assert from 'node:assert/strict';
import test from 'node:test';
import { openLayer } from './close-on-back.ts';

const page = Object.assign(new EventTarget(), {
  location: { pathname: '/notes/a' },
});
Object.defineProperty(globalThis, 'window', { value: page });
const settle = () => new Promise((resolve) => setTimeout(resolve, 5));

class CloseWatcher {
  static live: CloseWatcher[] = [];
  onclose: (() => void) | null = null;
  constructor() {
    CloseWatcher.live.push(this);
  }
  destroy(): void {
    CloseWatcher.live = CloseWatcher.live.filter((one) => one !== this);
  }
  /** Back of the phone goes to the newest watcher, one time. */
  static back(): boolean {
    const newest = CloseWatcher.live.pop();
    newest?.onclose?.();
    return newest !== undefined;
  }
}

function setBrowser({ watcher, touch }: { watcher: boolean; touch: boolean }) {
  if (watcher) Object.assign(page, { CloseWatcher });
  else Reflect.deleteProperty(page, 'CloseWatcher');
  Object.assign(page, { matchMedia: () => ({ matches: touch }) });
}

/** Opens a layer that closes, or that stays the first time. */
function open(closed: string[], name: string, stays = false) {
  let refuse = stays;
  const end = openLayer(() => {
    closed.push(name);
    if (refuse) refuse = false;
    else end();
  });
}

await test('Back closes the newest layer only, then the one under it', async () => {
  setBrowser({ watcher: true, touch: true });
  const closed: string[] = [];
  open(closed, 'settings');
  open(closed, 'new key');
  assert.equal(CloseWatcher.live.length, 1);
  CloseWatcher.back();
  assert.deepEqual(closed, ['new key']);
  await settle();
  CloseWatcher.back();
  assert.deepEqual(closed, ['new key', 'settings']);
  await settle();
  assert.equal(CloseWatcher.back(), false);
});

await test('a layer that stays gets the next Back too, after its question', async () => {
  setBrowser({ watcher: true, touch: true });
  const closed: string[] = [];
  open(closed, 'form', true);
  CloseWatcher.back();
  open(closed, 'question');
  await settle();
  CloseWatcher.back();
  await settle();
  CloseWatcher.back();
  assert.deepEqual(closed, ['form', 'question', 'form']);
});

await test('Escape of a keyboard stays with the layer and its lists', async () => {
  setBrowser({ watcher: true, touch: true });
  const closed: string[] = [];
  open(closed, 'dialog');
  page.dispatchEvent(Object.assign(new Event('keydown'), { key: 'Escape' }));
  CloseWatcher.back();
  assert.deepEqual(closed, []);
  await new Promise((resolve) => setTimeout(resolve, 120));
  CloseWatcher.back();
  assert.deepEqual(closed, ['dialog']);
});

await test('in another browser a new page closes the layers, and a change of the same page does not', () => {
  setBrowser({ watcher: false, touch: true });
  const closed: string[] = [];
  open(closed, 'search');
  open(closed, 'menu');
  page.dispatchEvent(new Event('popstate'));
  assert.deepEqual(closed, []);
  page.location.pathname = '/notes/b';
  page.dispatchEvent(new Event('popstate'));
  assert.deepEqual(closed, ['menu', 'search']);
});

await test('a computer gets no watcher', () => {
  setBrowser({ watcher: true, touch: false });
  const closed: string[] = [];
  open(closed, 'dialog');
  assert.equal(CloseWatcher.back(), false);
});
