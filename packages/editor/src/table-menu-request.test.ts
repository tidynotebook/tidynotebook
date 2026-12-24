/** The cell that an open table menu acts on while the note changes. */
import assert from 'node:assert/strict';
import test from 'node:test';
import { EditorState, type ChangeSpec } from '@codemirror/state';
import { cellAfter } from './table-menu-request.ts';

const note = 'Text\n\n| Name | Cost |\n| ---- | ---- |\n| Hose | 30   |\n';

/** The text after the cell of `at` when a menu is open during `changes`. */
function after(at: string, changes: ChangeSpec): string | null {
  const state = EditorState.create({ doc: note });
  const transaction = state.update({ changes });
  const pos = cellAfter(note.indexOf(at), transaction.changes);
  return pos === null ? null : transaction.newDoc.sliceString(pos, pos + 4);
}

await test('the cell of an open menu moves with the text above it', () => {
  assert.equal(
    after('Cost', { from: 0, insert: 'A new paragraph\n\n' }),
    'Cost',
  );
  assert.equal(after('Cost', { from: 0, to: 6 }), 'Cost');
  const row = note.indexOf('\n| Hose');
  assert.equal(after('30', { from: row, insert: '\n| Rake | 9    |' }), '30  ');
});

await test('a menu has no cell after another person removed its row', () => {
  const row = note.indexOf('\n| Hose');
  assert.equal(after('30', { from: row, to: note.length - 1 }), null);
  assert.equal(after('30', { from: 0, to: note.length }), null);
  assert.equal(
    cellAfter(null, EditorState.create({}).update({}).changes),
    null,
  );
});
