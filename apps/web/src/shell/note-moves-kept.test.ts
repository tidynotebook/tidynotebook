import assert from 'node:assert/strict';
import { test } from 'node:test';
import { noNoteMoves } from '../lib/note-moves.ts';
import { parseNoteMoves } from './note-moves-kept.ts';

await test('the kept moves of notes come back after a new start of the app', () => {
  const kept = {
    notes: [{ fileId: 'a', from: 'Work/a.md', to: 'Job/a.md' }],
    newFolders: ['Job'],
    folders: [{ from: 'Work', to: 'Job' }],
  };
  assert.deepEqual(parseNoteMoves(JSON.stringify(kept)), kept);
});

await test('a kept text of another shape gives no move', () => {
  for (const source of [null, '', 'x', '[]', '{}', '{"notes":[1,{"from":2}]}'])
    assert.deepEqual(parseNoteMoves(source), noNoteMoves);
  assert.deepEqual(
    parseNoteMoves('{"notes":[{"from":"a","to":"b"}],"newFolders":[1,"c"]}'),
    { notes: [], newFolders: ['c'], folders: [] },
  );
});
