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
  { id: 'g', label: 'Sık' },
  { id: 'h', label: 'İstanbul' },
  { id: 'i', label: 'Ofﬁce' },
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
  assert.deepEqual(ids('STRAẞE'), ['f']);
  assert.deepEqual(ids('sık'), ['g']);
  assert.deepEqual(ids('sik'), []);
  assert.deepEqual(ids('istanbul'), ['h']);
  assert.deepEqual(ids('office'), ['i']);
  assert.deepEqual(ids('QUEST'), ['b']);
  assert.deepEqual(ids('equipe cafe'), ['c']);
  assert.deepEqual(ids('東京'), ['d']);
  assert.deepEqual(ids('e'), ['a', 'b', 'c', 'f', 'i']);
  assert.deepEqual(ids('zzz'), []);
});

await test('the filter finds the start of another name of a row', () => {
  const languages = [
    { id: 'javascript', label: 'JavaScript', keywords: ['js', 'mjs'] },
    { id: 'cpp', label: 'C++', keywords: ['cpp', 'cc'] },
  ];
  const ids = (query: string) =>
    filterMenuItems(languages, query).map((row) => row.id);
  assert.deepEqual(ids('JS'), ['javascript']);
  assert.deepEqual(ids('cp'), ['cpp']);
  assert.deepEqual(ids('pp'), []);
  assert.deepEqual(ids('cc'), ['cpp']);
});

await test('a row with exactly the other name is first', () => {
  const languages = [
    { id: 'sql', label: 'SQL', keywords: ['tsql'] },
    { id: 'typescript', label: 'TypeScript', keywords: ['ts', 'tsx'] },
  ];
  assert.deepEqual(
    filterMenuItems(languages, 'ts').map((row) => row.id),
    ['typescript', 'sql'],
  );
});
