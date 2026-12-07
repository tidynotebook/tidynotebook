import assert from 'node:assert/strict';
import test from 'node:test';
import { filterShortcuts } from './shortcut-search.ts';

const rows = [
  { keys: 'Cmd or Ctrl + S', description: 'Save the note' },
  { keys: 'Cmd or Ctrl + K', description: 'Insert a link in the note' },
  {
    keys: 'Ctrl + Alt + Up arrow',
    apple: 'Ctrl + Alt + Up arrow',
    description: 'Move the line up',
  },
  { keys: 'F2', description: 'Rename the note' },
];

function found(query: string, apple = false): string[] {
  return filterShortcuts(rows, query, apple).map((row) => row.description);
}

await test('an empty query keeps every row in table order', () => {
  assert.deepEqual(
    found(''),
    rows.map((row) => row.description),
  );
  assert.deepEqual(
    found('   '),
    rows.map((row) => row.description),
  );
});

await test('the action name matches in any case and word order', () => {
  assert.deepEqual(found('LINK'), ['Insert a link in the note']);
  assert.deepEqual(found('note save'), ['Save the note']);
});

await test('the key text matches the table and the caps of the device', () => {
  assert.deepEqual(found('ctrl+k'), ['Insert a link in the note']);
  assert.deepEqual(found('Ctrl + K'), ['Insert a link in the note']);
  assert.deepEqual(found('f2'), ['Rename the note']);
  assert.deepEqual(found('⌘S', true), ['Save the note']);
  assert.deepEqual(found('command k', true), ['Insert a link in the note']);
  assert.deepEqual(found('option up', true), ['Move the line up']);
  assert.deepEqual(found('command', false), []);
});

await test('a query that matches nothing gives no rows', () => {
  assert.deepEqual(found('zebra'), []);
});
