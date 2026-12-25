import assert from 'node:assert/strict';
import test from 'node:test';
import { paletteNoteActions } from './palette-note-actions.ts';
import { rankActions, recentNotes } from './palette-ranking.ts';

const action = (label: string, keywords = '') => ({
  id: label,
  label,
  keywords,
  icon: 'open' as const,
  run: () => {},
});
const actions = [
  action('New note', 'create add'),
  action('New folder', 'create add group'),
  action('Copy this note as Markdown', 'clipboard text'),
  action('Make a copy of this note', 'duplicate clone'),
  action('Toggle theme', 'dark light system'),
  action('Go to Trash', 'deleted restore'),
];
const found = (query: string) => {
  const ranked = rankActions(query, actions);
  return [ranked.sure, ...ranked.actions.map(({ label }) => label)];
};

await test('the words of an action match in any order, by their start and by keyword', () => {
  assert.equal(rankActions(' ', actions).actions.length, actions.length);
  assert.deepEqual(found('folder new'), [true, 'New folder']);
  assert.deepEqual(found('tra'), [true, 'Go to Trash']);
  assert.deepEqual(found('dark'), [true, 'Toggle theme']);
  assert.deepEqual(found('create note'), [true, 'New note']);
  assert.equal(found('nothing here').length, 1);
});

await test('an action that starts with the query comes first', () => {
  assert.deepEqual(found('copy'), [
    true,
    'Copy this note as Markdown',
    'Make a copy of this note',
  ]);
});

await test('one letter with a sign is the name of a thing, and no action answers it', () => {
  for (const query of ['c++', 'c#', '"c++"', 'c++ note'])
    assert.deepEqual(found(query), [true]);
  assert.deepEqual(found('new-note'), [true, 'New note']);
  assert.ok(found('c').length > 1);
});

await test('initials and a typing error are a guess', () => {
  assert.deepEqual(found('nf'), [false, 'New folder']);
  assert.deepEqual(found('togle theem'), [false, 'Toggle theme']);
});

await test('the notes to return to are the last opened and then the last changed', () => {
  const note = (fileId: string) => ({ fileId, path: fileId, updatedAt: '' });
  const signal = (openedAt: number | null, changedAt: number) => ({
    openedAt,
    changedAt,
    opens: 1,
  });
  const signals = new Map([
    ['open', signal(9, 9)],
    ['before', signal(8, 1)],
    ['earlier', signal(7, 2)],
    ['changed', signal(null, 6)],
    ['old', signal(null, 3)],
  ]);
  assert.deepEqual(
    recentNotes([...signals.keys()].map(note), signals, 'open', 3).map(
      ({ fileId }) => fileId,
    ),
    ['before', 'earlier', 'changed'],
  );
});

await test('a viewer cannot rename or move a note', () => {
  const ids = (readOnly: boolean) =>
    paletteNoteActions(readOnly, () => {}).map(({ id }) => id);
  assert.deepEqual(ids(true), ['open', 'open-tab', 'copy-link', 'history']);
  assert.deepEqual(
    ids(false).filter((id) => !ids(true).includes(id)),
    ['rename', 'move'],
  );
});

await test('an action that takes a note away answers to whole words alone', () => {
  const trash = {
    ...action('Move this note to Trash', 'delete trash remove'),
    careful: true as const,
  };
  const labels = (query: string) =>
    rankActions(query, [trash]).actions.map(({ label }) => label);
  for (const query of ['remote', 'removed', 'delegate', 'rem', 'mtnt'])
    assert.deepEqual(labels(query), [], query);
  for (const query of ['remove', 'delete', 'move this note'])
    assert.deepEqual(labels(query), [trash.label], query);
});
