import assert from 'node:assert/strict';
import test from 'node:test';
import {
  forgetIdleOpenedNotes,
  forgetOpenedNotes,
  parseOpenedNotes,
  withOpenedNote,
} from './opened-notes.ts';

await test('the last opened note comes first and counts its opens', () => {
  let opened = withOpenedNote(new Map(), 'a', 1_000);
  opened = withOpenedNote(opened, 'b', 2_000);
  opened = withOpenedNote(opened, 'a', 200_000);
  assert.deepEqual(
    [...opened],
    [
      ['a', { openedAt: 200_000, opens: 2 }],
      ['b', { openedAt: 2_000, opens: 1 }],
    ],
  );
});

await test('a reload of the same note is no second open', () => {
  const opened = withOpenedNote(
    withOpenedNote(new Map(), 'a', 1_000),
    'a',
    5_000,
  );
  assert.deepEqual(opened.get('a'), { openedAt: 5_000, opens: 1 });
});

await test('a damaged record is no record', () => {
  assert.equal(parseOpenedNotes('{').size, 0);
  assert.equal(parseOpenedNotes('{"a":1}').size, 0);
  assert.equal(parseOpenedNotes('[["a","x",1],["b",3,1]]').size, 1);
});

function deviceWith(...names: string[]) {
  const kept = new Set(names);
  return {
    kept,
    get length() {
      return kept.size;
    },
    key: (at: number) => [...kept][at] ?? null,
    removeItem: (key: string) => void kept.delete(key),
  };
}

const ofTwoAccounts = [
  'notesapp.opened-notes:a:one',
  'notesapp.opened-notes:a:two',
  'notesapp.opened-notes:ab:one',
  'notesapp.theme',
];

await test('the removal of an account forgets its record alone', () => {
  const device = deviceWith(...ofTwoAccounts);
  forgetOpenedNotes('a', device);
  assert.deepEqual(
    [...device.kept],
    ['notesapp.opened-notes:ab:one', 'notesapp.theme'],
  );
});

await test('a sign-in keeps the record of its account alone', () => {
  const device = deviceWith(...ofTwoAccounts);
  forgetIdleOpenedNotes('ab', device);
  assert.deepEqual(
    [...device.kept],
    ['notesapp.opened-notes:ab:one', 'notesapp.theme'],
  );
});

await test('a sign-out keeps no record', () => {
  const device = deviceWith(...ofTwoAccounts);
  forgetIdleOpenedNotes(null, device);
  assert.deepEqual([...device.kept], ['notesapp.theme']);
});
