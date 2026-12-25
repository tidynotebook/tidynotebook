import assert from 'node:assert/strict';
import test from 'node:test';
import { shortcuts } from '@tidynotebook/editor';
import { treeShortcuts } from '../lib/tree-shortcuts.ts';
import { filterShortcuts, queryKeys } from './shortcut-search.ts';

const rows = [
  { keys: 'Cmd or Ctrl + S', description: 'Save the note' },
  { keys: 'Cmd or Ctrl + K', description: 'Insert a link in the note' },
  { keys: 'Cmd or Ctrl + P', description: 'Open the command palette' },
  { keys: 'Cmd or Ctrl + /', description: 'Show keyboard shortcuts' },
  { keys: 'Cmd or Ctrl + 1 to 6', description: 'Heading level 1 to 6' },
  { keys: 'Tab or Cmd or Ctrl + ]', description: 'Indent the list item' },
  { keys: 'Shift + Tab', description: 'Move to the previous cell of a table' },
  { keys: 'Alt + Up arrow', description: 'Move the list item up' },
  {
    keys: 'Shift + Up arrow or Shift + Down arrow',
    description: 'Extend the sidebar selection',
  },
  {
    keys: 'Delete',
    apple: 'Delete or Cmd + Backspace',
    description: 'Move the selected sidebar rows to Trash',
  },
  { keys: 'Escape', description: 'Close the find panel or the dialog' },
  { keys: 'F2', description: 'Rename the focused sidebar row' },
  { keys: 'F2', description: 'Edit the focused task in the list' },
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

await test('one key combination must hold every key of the query', () => {
  assert.deepEqual(found('ctrl+k'), ['Insert a link in the note']);
  assert.deepEqual(found('Ctrl + K'), ['Insert a link in the note']);
  assert.deepEqual(found('command k', true), ['Insert a link in the note']);
  assert.deepEqual(found('⌘K', true), ['Insert a link in the note']);
  assert.deepEqual(found('option up', true), ['Move the list item up']);
  // Off an Apple keyboard, Command is no key, so only the action matches.
  assert.deepEqual(found('command'), ['Open the command palette']);
  // Tab and Cmd or Ctrl are two alternatives of one row, not one combination.
  assert.deepEqual(found('tab+ctrl'), []);
  assert.deepEqual(found('shift+tab'), [
    'Move to the previous cell of a table',
  ]);
});

await test('a key range is one combination for each key in it', () => {
  assert.deepEqual(found('ctrl+2'), ['Heading level 1 to 6']);
  assert.deepEqual(found('ctrl 6'), ['Heading level 1 to 6']);
  assert.deepEqual(found('ctrl+7'), []);
  assert.deepEqual(found('ctrl+2+3'), []);
});

await test('an arrow key name of two words stays one key', () => {
  assert.deepEqual(queryKeys('Alt + Up arrow'), ['alt', 'up arrow']);
  assert.deepEqual(found('Alt + Up arrow'), ['Move the list item up']);
  assert.deepEqual(found('Shift + Up arrow'), ['Extend the sidebar selection']);
  assert.deepEqual(found('shift down arrow'), ['Extend the sidebar selection']);
  assert.deepEqual(found('⌥↑', true), ['Move the list item up']);
});

await test('a query of one character matches whole keys only', () => {
  assert.deepEqual(found('S'), ['Save the note']);
  assert.deepEqual(found('k'), ['Insert a link in the note']);
  assert.deepEqual(found('/'), ['Show keyboard shortcuts']);
});

await test('the modifier answers only to the name of this device', () => {
  assert.deepEqual(found('ctrl+k', true), []);
  assert.deepEqual(found('cmd+k', false), []);
  assert.deepEqual(found('cmd+k', true), ['Insert a link in the note']);
  // The Trash key of a Mac is Command and Backspace, with no Ctrl form.
  assert.deepEqual(found('ctrl+backspace', true), []);
  assert.deepEqual(found('cmd+backspace', true), [
    'Move the selected sidebar rows to Trash',
  ]);
  assert.deepEqual(found('backspace', false), []);
});

await test('a letter names a whole key, and a longer word starts a key name', () => {
  assert.deepEqual(found('esc'), ['Close the find panel or the dialog']);
  assert.deepEqual(found('shi'), [
    'Move to the previous cell of a table',
    'Extend the sidebar selection',
  ]);
  assert.deepEqual(found('ctrl s'), ['Save the note']);
});

await test('rows that share a key line are each listed', () => {
  assert.deepEqual(found('f2'), [
    'Rename the focused sidebar row',
    'Edit the focused task in the list',
  ]);
});

await test('a query that matches nothing gives no rows', () => {
  assert.deepEqual(found('zebra'), []);
});

await test('the query splits at spaces, plus signs and key signs', () => {
  assert.deepEqual(queryKeys('⌘⇧K'), ['⌘', '⇧', 'k']);
  assert.deepEqual(queryKeys(' Ctrl +  Shift+x '), ['ctrl', 'shift', 'x']);
});

await test('the dialog table finds F2, the heading shortcut and arrow keys', () => {
  const table = [...shortcuts, ...treeShortcuts];
  const names = (query: string, apple = false) =>
    filterShortcuts(table, query, apple).map((row) => row.description);
  assert.ok(names('F2').includes('Rename the focused sidebar row'));
  assert.deepEqual(names('ctrl+2'), ['Heading level 1 to 6']);
  assert.deepEqual(names('ctrl+2+3'), []);
  assert.ok(names('Alt + Up arrow').length > 0);
  assert.ok(names('Shift + Up arrow').includes('Extend the sidebar selection'));
  assert.ok(names('S').length < 5);
  assert.deepEqual(names('ctrl+backspace', true), []);
});
