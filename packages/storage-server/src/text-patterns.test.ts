import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { foldText } from '@tidynotebook/core';
import { openTestDatabase, type TestDatabase } from '../testing/database.ts';
import {
  textPattern,
  wholeWordsPattern,
  wordPattern,
} from './text-patterns.ts';

let database: TestDatabase;

before(async () => {
  database = await openTestDatabase();
});
after(async () => {
  await database[Symbol.asyncDispose]();
});

const holds = async (text: string, pattern: string): Promise<unknown> =>
  (
    await database.admin.query<{ holds: boolean }>(
      'select $1::text ~ ($2 collate "C") as holds',
      [text, pattern],
    )
  ).rows[0]?.holds;

void test('a pattern finds the same texts as a fold', async () => {
  for (const [query, text] of [
    ['était très', 'il ÉTAIT TRÈS'],
    ['était très', 'il e\u0301tait tre\u0300s'],
    ['strasse', 'Die STRA\u1e9eE'],
    ['straße', 'Die Strasse'],
    ['office', 'the o\ufb03ce'],
    ['a ... b', 'a \u2026 b'],
    ["don't", 'I don\u2019t'],
    ['✓', '✔ ✓\ufe0e'],
    ['✓', '✔'],
    ['ab', '\uff21\uff22'],
    ['ab', 'a b'],
    ['会議', '東京の会議室'],
    ['ガ', 'カ'],
    ['c++', 'C++'],
    ['x^y]-\\', 'X^Y]-\\'],
    ['a.c', 'abc'],
    ['οσ', 'ΟΣ'],
    ['istanbul', 'İstanbul'],
    ['tm', 'X™'],
  ] as const) {
    const folded = foldText(query);
    assert.equal(
      await holds(text, textPattern(folded)),
      foldText(text).includes(folded),
      `${query} in ${text}`,
    );
  }
});

void test('a word can have an apostrophe, and whole words end at a letter', async () => {
  assert.equal(await holds('It\u2019s here', wordPattern('its')), true);
  assert.equal(await holds('It is', wordPattern('its')), false);
  assert.equal(await holds('one of the', wholeWordsPattern('of the')), true);
  assert.equal(await holds('one of these', wholeWordsPattern('of the')), false);
  assert.equal(await holds('東京の会議室', wholeWordsPattern('会議')), true);
});
