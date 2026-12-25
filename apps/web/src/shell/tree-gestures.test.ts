import assert from 'node:assert/strict';
import test from 'node:test';
import { Window } from 'happy-dom';
import { emptySelection, toggleRow } from '../lib/tree-selection.ts';
import { initialTreeState } from '../lib/tree-state.ts';
import { treeGestures } from './tree-gestures.ts';

const page = new Window();
Object.defineProperty(globalThis, 'document', { value: page.document });
Object.defineProperty(globalThis, 'Element', { value: page.Element });

/** Presses a key on the row of a note and answers what the tree did. */
function press(
  name: string,
  { openKey = 'other', selected = false, ring = 'hidden' } = {},
) {
  document.documentElement.dataset['focusRing'] = ring;
  document.body.innerHTML = '<div data-row-key="note:a" tabindex="0"></div>';
  const row = document.querySelector<HTMLElement>('[data-row-key]');
  assert.ok(row !== null);
  row.focus();
  const ran: string[] = [];
  const selection = selected
    ? toggleRow(emptySelection, 'note:a')
    : emptySelection;
  const ignore = (): void => {};
  const { onKeyDown } = treeGestures({
    rows: [
      {
        kind: 'note',
        key: 'note:a',
        parentKey: null,
        level: 1,
        posInSet: 1,
        setSize: 1,
        name: 'a',
        note: {
          fileId: 'a',
          path: 'a.md',
          createdAt: '',
          updatedAt: '',
          localOnly: false,
          unsent: false,
        },
      },
    ],
    order: ['note:a'],
    state: { ...initialTreeState, selection, focusKey: 'note:a' },
    send: ignore,
    openKey,
    selectedFolder: '',
    elements: { current: new Map([['note:a', row]]) },
    focusRow: ignore,
    openNote: ignore,
    selectFolder: ignore,
    toggleFolder: ignore,
    openMenu: ignore,
    run: (action, keys) => ran.push(`${action} ${keys.join()}`),
    keysFor: (key) => [key],
  });
  onKeyDown({
    key: name,
    target: row,
    shiftKey: false,
    ctrlKey: false,
    metaKey: false,
    altKey: false,
    preventDefault: ignore,
    stopPropagation: ignore,
  });
  return { ran, ring: document.documentElement.dataset['focusRing'] };
}

await test('Delete and F2 only show the ring of a row that has no mark', () => {
  for (const key of ['Delete', 'F2'])
    assert.deepEqual(press(key), { ran: [], ring: 'visible' });
});

await test('Delete and F2 act on the open, the selected and the ringed row', () => {
  const marks = [
    { openKey: 'note:a' },
    { selected: true },
    { ring: 'visible' },
  ];
  for (const mark of marks) {
    assert.deepEqual(press('Delete', mark).ran, ['move-to-trash note:a']);
    assert.deepEqual(press('F2', mark).ran, ['rename note:a']);
  }
});
