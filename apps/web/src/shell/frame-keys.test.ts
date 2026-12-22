import assert from 'node:assert/strict';
import test from 'node:test';
import { frameKeyCommand, isShortcutsKey } from './frame-keys.ts';

const press = {
  key: '',
  code: '',
  metaKey: false,
  ctrlKey: true,
  shiftKey: false,
  altKey: false,
  isComposing: false,
};

await test('each key of the frame runs its command', () => {
  for (const [key, command] of [
    ['Control', 'loadPalette'],
    ['p', 'openPalette'],
    ['O', 'openPalette'],
    ['\\', 'toggleSidebar'],
    [',', 'openSettings'],
    ['b', null],
  ] as const)
    assert.equal(frameKeyCommand({ ...press, key }), command, key);
  assert.equal(frameKeyCommand({ ...press, key: 'p', ctrlKey: false }), null);
});

await test('Shift changes the backslash key to the side panel on each layout', () => {
  for (const key of ['|', '\\'])
    assert.equal(
      frameKeyCommand({ ...press, key, code: 'Backslash', shiftKey: true }),
      'toggleSidePanel',
    );
});

await test('text input keeps the slash key', () => {
  assert.equal(isShortcutsKey({ ...press, key: '/' }), true);
  assert.equal(isShortcutsKey({ ...press, key: '/', ctrlKey: false }), false);
  assert.equal(isShortcutsKey({ ...press, key: '/', altKey: true }), false);
  assert.equal(
    isShortcutsKey({ ...press, key: '/', isComposing: true }),
    false,
  );
});
