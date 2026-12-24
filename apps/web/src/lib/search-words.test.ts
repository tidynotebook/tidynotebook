import assert from 'node:assert/strict';
import test from 'node:test';
import { morePlaces, searchNotice } from './search-words.ts';

const facts = {
  openFilter: null,
  device: 'ready',
  server: false,
  more: false,
  total: 3,
} as const;

await test('a device that holds every note says nothing', () => {
  assert.equal(searchNotice(facts), '');
  assert.equal(searchNotice({ ...facts, server: true, more: true }), '');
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
    searchNotice({ ...facts, device: 'partial', server: true, more: true }),
    /one place for each of them\. There can be more/,
  );
});

await test('an empty list needs no reason when the server looked too', () => {
  const none = { ...facts, device: 'partial', total: 0 } as const;
  assert.equal(searchNotice({ ...none, server: true }), '');
  assert.notEqual(searchNotice(none), '');
  // The device can hold words that the server does not have yet.
  assert.match(
    searchNotice({ ...none, device: 'failed', server: true }),
    /could not search its notes\.$/,
  );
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
