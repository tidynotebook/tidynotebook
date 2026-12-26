import assert from 'node:assert/strict';
import test from 'node:test';
import { settingsMove } from './settings-address.ts';

await test('on a phone, Back goes from a page of Settings to its list', () => {
  // The app opened the list with one entry, and the page adds one more.
  assert.equal(settingsMove('general', 1, true), 'push');
  assert.equal(settingsMove('', 2, false), -1);
  assert.equal(settingsMove(null, 2, false), -2);
});

await test('a page beside its list, or one that opened alone, adds no entry', () => {
  assert.equal(settingsMove('general', 1, false), 'replace');
  assert.equal(settingsMove('', 1, false), 'replace');
  assert.equal(settingsMove(null, 1, false), -1);
});

await test('Settings from a link keeps the history as it is', () => {
  assert.equal(settingsMove('general', 0, true), 'replace');
  assert.equal(settingsMove(null, 0, false), 'replace');
});
