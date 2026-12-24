import assert from 'node:assert/strict';
import test from 'node:test';
import { morePlaces, searchNotice } from './search-words.ts';

const facts = {
  openFilter: null,
  device: 'ready',
  server: null,
  more: false,
  total: 3,
} as const;

await test('a device that holds every note says nothing', () => {
  assert.equal(searchNotice(facts), '');
  assert.equal(searchNotice({ ...facts, server: 'answered', more: true }), '');
});

await test('a list that can lack a note says why', () => {
  assert.match(
    searchNotice({ ...facts, device: 'partial' }),
    /not on this device yet\. They do not show/,
  );
  assert.match(
    searchNotice({ ...facts, device: 'failed' }),
    /could not search its notes\.$/,
  );
  assert.match(
    searchNotice({
      ...facts,
      device: 'partial',
      server: 'answered',
      more: true,
    }),
    /one place for each of them\. There can be more/,
  );
});

await test('an empty list needs no reason when the server looked too', () => {
  const none = { ...facts, device: 'partial', total: 0 } as const;
  assert.equal(searchNotice({ ...none, server: 'answered' }), '');
  assert.notEqual(searchNotice(none), '');
  // The device can hold words that the server does not have yet.
  assert.match(
    searchNotice({ ...none, device: 'failed', server: 'answered' }),
    /could not search its notes\.$/,
  );
});

await test('a server that gives no answer is not an empty answer', () => {
  for (const total of [0, 3]) {
    const facing = { ...facts, server: 'failed', total } as const;
    assert.equal(
      searchNotice({ ...facing, device: 'partial' }),
      'Some notes are not on this device yet. The server did not answer, so notes can be missing here.',
    );
    assert.match(
      searchNotice({ ...facing, device: 'failed' }),
      /could not search its notes\. The server did not answer/,
    );
  }
});

await test('a filter that does not count comes first', () => {
  assert.equal(
    searchNotice({ ...facts, openFilter: 'Type a day.', device: 'failed' }),
    'Type a day.',
  );
});

await test('the count of hidden places reads well', () => {
  assert.equal(morePlaces(1), 'Show 1 more place');
  assert.equal(morePlaces(4), 'Show 4 more places');
});
