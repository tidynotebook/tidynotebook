import assert from 'node:assert/strict';
import test from 'node:test';
import { filterMenuItems } from './menu-search.ts';

const rows = [
  { id: 'a', label: 'Personal' },
  { id: 'b', label: 'Requestly' },
  { id: 'c', label: 'Équipe Café' },
  { id: 'd', label: '東京チーム' },
  { id: 'e', label: 'ΟΣ' },
  { id: 'f', label: 'Straße' },
];

await test('the filter matches part of a name, ignoring case and accents', () => {
  const ids = (query: string) =>
    filterMenuItems(rows, query).map((row) => row.id);
  const all = rows.map((row) => row.id);
  assert.deepEqual(ids(''), all);
  assert.deepEqual(ids('   '), all);
  assert.deepEqual(ids('Σ'), ['e']);
  assert.deepEqual(ids('ος'), ['e']);
  assert.deepEqual(ids('strasse'), ['f']);
  assert.deepEqual(ids('QUEST'), ['b']);
  assert.deepEqual(ids('equipe cafe'), ['c']);
  assert.deepEqual(ids('東京'), ['d']);
  assert.deepEqual(ids('e'), ['a', 'b', 'c', 'f']);
  assert.deepEqual(ids('zzz'), []);
});
