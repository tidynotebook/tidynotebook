import assert from 'node:assert/strict';
import test from 'node:test';
import {
  blockCopyMessage,
  blockDeletedMessage,
  blockRows,
} from './block-rows.ts';

const nothing = {
  copy: () => {},
  duplicate: () => {},
  move: () => {},
  delete: () => {},
};
const labels = (canDuplicate: boolean, readOnly: boolean): readonly string[] =>
  blockRows({ noun: 'section', canDuplicate }, readOnly, nothing).map(
    ({ label }) => label,
  );

await test('the rows name what an action takes', () => {
  assert.deepEqual(labels(true, false), [
    'Copy section',
    'Duplicate section',
    'Move section to a new note',
    'Delete section',
  ]);
  assert.deepEqual(labels(false, false), [
    'Copy section',
    'Move section to a new note',
    'Delete section',
  ]);
});

await test('a person who only reads can copy and change nothing', () => {
  assert.deepEqual(labels(true, true), ['Copy section']);
});

await test('the palette does not propose the deletion by itself', () => {
  const last = blockRows(
    { noun: 'block', canDuplicate: true },
    false,
    nothing,
  ).at(-1);
  assert.equal(last?.careful, true);
});

await test('the messages say what happened', () => {
  assert.equal(
    blockCopyMessage('items', true),
    'The items are on the clipboard.',
  );
  assert.equal(
    blockCopyMessage('block', false),
    'This browser could not copy the block.',
  );
  assert.equal(blockDeletedMessage('section'), 'Section deleted.');
});
