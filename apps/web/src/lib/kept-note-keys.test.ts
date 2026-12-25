import assert from 'node:assert/strict';
import test from 'node:test';
import {
  forgetIdleKeptNoteKeys,
  forgetKeptNoteKeys,
  parseKeptNoteKeys,
  withKeptNoteKeys,
  type KeptNoteKeys,
} from './kept-note-keys.ts';

await test('the last changed note comes first, and an open note leaves', () => {
  let kept: KeptNoteKeys = new Map();
  kept = withKeptNoteKeys(kept, 'a', ['1-x-1']);
  kept = withKeptNoteKeys(kept, 'b', ['2-y-1']);
  kept = withKeptNoteKeys(kept, 'a', ['1-x-1', '2-z-1']);
  assert.deepEqual([...kept.keys()], ['a', 'b']);
  assert.deepEqual(kept.get('a'), ['1-x-1', '2-z-1']);
  assert.deepEqual([...withKeptNoteKeys(kept, 'a', []).keys()], ['b']);
});

await test('the record has a limit for notes and for sections', () => {
  let kept: KeptNoteKeys = new Map();
  for (let at = 0; at <= 100; at++)
    kept = withKeptNoteKeys(kept, `note-${String(at)}`, ['1-x-1']);
  assert.equal(kept.size, 100);
  assert.equal(kept.has('note-0'), false);
  const many = Array.from({ length: 201 }, (_, at) => `1-x-${String(at)}`);
  assert.equal(withKeptNoteKeys(kept, 'long', many).get('long')?.length, 200);
});

await test('a damaged record is no record', () => {
  assert.equal(parseKeptNoteKeys(null).size, 0);
  assert.equal(parseKeptNoteKeys('{').size, 0);
  assert.equal(parseKeptNoteKeys('{"a":1}').size, 0);
  assert.deepEqual(
    [...parseKeptNoteKeys('[["a","1-x-1",3],["b"],7,["c","2-y-1"]]')],
    [
      ['a', ['1-x-1']],
      ['c', ['2-y-1']],
    ],
  );
});

await test('a sign-out forgets the record of the account', () => {
  const kept = new Set([
    'notesapp.closed-sections:a:one',
    'notesapp.note-places:a:one',
    'notesapp.closed-sections:ab:one',
    'notesapp.note-places:ab:one',
    'notesapp.theme',
  ]);
  const device = {
    get length() {
      return kept.size;
    },
    key: (at: number) => [...kept][at] ?? null,
    removeItem: (key: string) => void kept.delete(key),
  };
  forgetKeptNoteKeys('a', device);
  assert.equal(kept.size, 3);
  forgetIdleKeptNoteKeys('ab', device);
  assert.equal(kept.size, 3);
  forgetIdleKeptNoteKeys(null, device);
  assert.deepEqual([...kept], ['notesapp.theme']);
});
