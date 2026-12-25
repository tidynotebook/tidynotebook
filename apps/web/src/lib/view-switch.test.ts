import assert from 'node:assert/strict';
import test from 'node:test';
import { createViewSwitch } from './view-switch.ts';

function deviceStorage() {
  const kept = new Map<string, string>();
  return {
    kept,
    getItem: (key: string) => kept.get(key) ?? null,
    setItem: (key: string, value: string) => void kept.set(key, value),
    removeItem: (key: string) => void kept.delete(key),
  };
}

await test('a switch starts off and tells each reader of a change once', () => {
  const mode = createViewSwitch();
  let told = 0;
  const stop = mode.subscribe(() => (told += 1));
  assert.equal(mode.read(), false);
  mode.set(true);
  mode.set(true);
  assert.deepEqual([mode.read(), told], [true, 1]);
  stop();
  mode.set(false);
  assert.deepEqual([mode.read(), told], [false, 1]);
});

await test('a switch with a key keeps its choice on the device', () => {
  const storage = deviceStorage();
  const open = () => createViewSwitch('key', () => storage);
  assert.equal(open().read(), false);
  open().set(true);
  assert.equal(open().read(), true);
  const again = open();
  again.set(false);
  assert.equal(open().read(), false);
  assert.equal(storage.kept.size, 0, 'the usual state leaves no record');
});

await test('a device that refuses storage still changes the switch', () => {
  const refused = createViewSwitch('key', () => {
    throw new Error('refused');
  });
  refused.set(true);
  assert.equal(refused.read(), true);
});
