import assert from 'node:assert/strict';
import test from 'node:test';
import {
  treeKeyIntent,
  treeShortcuts,
  type TreeKey,
  type TreeKeyIntent,
} from './tree-keys.ts';

/** One key press with no modifier unless the case names one. */
function press(key: string, modifiers: Partial<TreeKey> = {}): TreeKey {
  return {
    key,
    shiftKey: false,
    ctrlKey: false,
    metaKey: false,
    altKey: false,
    ...modifiers,
  };
}

await test('the arrows, Home and End move the focus', () => {
  assert.equal(treeKeyIntent(press('ArrowDown')), 'next');
  assert.equal(treeKeyIntent(press('ArrowUp')), 'previous');
  assert.equal(treeKeyIntent(press('Home')), 'first');
  assert.equal(treeKeyIntent(press('End')), 'last');
  assert.equal(treeKeyIntent(press('ArrowRight')), 'expand');
  assert.equal(treeKeyIntent(press('ArrowLeft')), 'collapse');
});

await test('Shift with an arrow extends the selection', () => {
  assert.equal(
    treeKeyIntent(press('ArrowDown', { shiftKey: true })),
    'extend-next',
  );
  assert.equal(
    treeKeyIntent(press('ArrowUp', { shiftKey: true })),
    'extend-previous',
  );
});

await test('F2 renames and Enter opens', () => {
  // Issue 255: no row renamed with F2.
  assert.equal(treeKeyIntent(press('F2')), 'rename');
  assert.equal(treeKeyIntent(press('Enter')), 'activate');
});

await test('Shift + F10 and the Menu key open the menu', () => {
  assert.equal(treeKeyIntent(press('F10', { shiftKey: true })), 'menu');
  assert.equal(treeKeyIntent(press('ContextMenu')), 'menu');
  assert.equal(treeKeyIntent(press('F10')), null);
});

await test('Space, Ctrl or Cmd and A, and Escape decide the selection', () => {
  assert.equal(treeKeyIntent(press(' ')), 'toggle-select');
  assert.equal(treeKeyIntent(press(' ', { ctrlKey: true })), 'toggle-select');
  assert.equal(treeKeyIntent(press('a', { ctrlKey: true })), 'select-all');
  assert.equal(treeKeyIntent(press('a', { metaKey: true })), 'select-all');
  assert.equal(treeKeyIntent(press('a')), null);
  assert.equal(treeKeyIntent(press('Escape')), 'clear');
});

await test('Delete, and Cmd + Backspace on a Mac, move to Trash', () => {
  assert.equal(treeKeyIntent(press('Delete')), 'trash');
  assert.equal(treeKeyIntent(press('Backspace', { metaKey: true })), 'trash');
  assert.equal(treeKeyIntent(press('Backspace')), null);
});

await test('a key the tree does not own is left alone', () => {
  assert.equal(treeKeyIntent(press('Tab')), null);
  assert.equal(treeKeyIntent(press('x')), null);
  assert.equal(treeKeyIntent(press('ArrowDown', { altKey: true })), null);
  assert.equal(treeKeyIntent(press('p', { ctrlKey: true })), null);
});

/** The key value of the browser for each key name of the table. */
const keyValues: Readonly<Record<string, string>> = {
  'Up arrow': 'ArrowUp',
  'Down arrow': 'ArrowDown',
  'Left arrow': 'ArrowLeft',
  'Right arrow': 'ArrowRight',
  Space: ' ',
  Menu: 'ContextMenu',
  A: 'a',
};

/** The key presses that one key line of the table writes. */
function pressesOf(line: string): TreeKey[] {
  return line
    .split('Cmd or Ctrl')
    .join('Mod')
    .split(' or ')
    .map((alternative) => {
      const keys = alternative.split(' + ');
      const key = keys.at(-1) ?? '';
      return press(keyValues[key] ?? key, {
        shiftKey: keys.includes('Shift'),
        ctrlKey: keys.includes('Mod'),
      });
    });
}

await test('every key of the shortcut table runs a tree intent, and every intent is listed', () => {
  const listed = new Set<TreeKeyIntent>();
  for (const row of treeShortcuts)
    for (const line of [row.keys, row.apple ?? row.keys])
      for (const key of pressesOf(line)) {
        const intent =
          key.key === 'Backspace'
            ? treeKeyIntent({ ...key, ctrlKey: false, metaKey: true })
            : treeKeyIntent(key);
        assert.notEqual(intent, null, `${row.description}: ${line}`);
        if (intent !== null) listed.add(intent);
      }
  const intents: readonly TreeKeyIntent[] = [
    'next',
    'previous',
    'first',
    'last',
    'extend-next',
    'extend-previous',
    'expand',
    'collapse',
    'activate',
    'toggle-select',
    'select-all',
    'clear',
    'rename',
    'menu',
    'trash',
  ];
  assert.deepEqual([...listed].sort(), [...intents].sort());
  assert.ok(treeShortcuts.some((row) => row.keys === 'F2'));
});
