import assert from 'node:assert/strict';
import test from 'node:test';
import { editAnchor, keepEditedRow } from './edit-anchor.ts';

type Row = { readonly id: string; readonly v: number };
const keyOf = (row: Row) => row.id;
const groups = [
  ['Overdue', [{ id: 'a', v: 1 }]],
  [
    'Today',
    [
      { id: 'b', v: 1 },
      { id: 'c', v: 1 },
    ],
  ],
] as const;

await test('the edited row stays in its group when a sync change moves it', () => {
  const anchor = editAnchor(groups, 'b', keyOf);
  assert.ok(anchor);
  const moved = [
    [
      'Overdue',
      [
        { id: 'a', v: 1 },
        { id: 'b', v: 2 },
      ],
    ],
    ['Today', [{ id: 'c', v: 1 }]],
  ] as const;
  assert.deepEqual(keepEditedRow(moved, anchor, keyOf), [
    ['Overdue', [{ id: 'a', v: 1 }]],
    [
      'Today',
      [
        { id: 'b', v: 2 },
        { id: 'c', v: 1 },
      ],
    ],
  ]);
});

await test('the edited row stays when a sync change takes it out of the list', () => {
  const anchor = editAnchor(groups, 'a', keyOf);
  assert.ok(anchor);
  const left = [groups[1]] as const;
  assert.deepEqual(keepEditedRow(left, anchor, keyOf), [
    ['Overdue', [{ id: 'a', v: 1 }]],
    groups[1],
  ]);
});

await test('groups without an edit or with the row in place stay the same', () => {
  assert.equal(keepEditedRow(groups, null, keyOf), groups);
  const anchor = editAnchor(groups, 'c', keyOf);
  assert.equal(keepEditedRow(groups, anchor, keyOf), groups);
});

await test('the edited row keeps its place when a sync change reorders its group', () => {
  const anchor = editAnchor(groups, 'b', keyOf);
  const reordered = [
    ['Overdue', [{ id: 'a', v: 1 }]],
    [
      'Today',
      [
        { id: 'c', v: 1 },
        { id: 'b', v: 2 },
      ],
    ],
  ] as const;
  assert.deepEqual(keepEditedRow(reordered, anchor, keyOf), [
    ['Overdue', [{ id: 'a', v: 1 }]],
    [
      'Today',
      [
        { id: 'b', v: 2 },
        { id: 'c', v: 1 },
      ],
    ],
  ]);
});
