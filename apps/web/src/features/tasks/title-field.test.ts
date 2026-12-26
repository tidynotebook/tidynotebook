import assert from 'node:assert/strict';
import test from 'node:test';
import { loadTaskParser } from '@tidynotebook/core';
import { taskTitleMatches } from '../../lib/task-title-matches.ts';
import { matchWords } from './title-field.tsx';

const parser = await loadTaskParser();

/** What a screen reader says for a line. */
function heard(line: string): readonly string[] {
  const { parts } = parser.parseTaskInput(line, {
    instant: Date.now(),
    timeZone: 'UTC',
    dateOrder: 'dmy',
    members: [],
  });
  return matchWords(taskTitleMatches(line, parts), String).map(
    ({ words }) => words,
  );
}

await test('a screen reader hears each part of a line one time', () => {
  const [repeat, ...others] = heard('Swim every day for 2 weeks');
  assert.match(repeat ?? '', /^Repeat, Daily until \w+ \d+ \w+( \d{4})?$/);
  assert.deepEqual(others, []);
  assert.deepEqual(heard('Swim every day p1'), [
    'Repeat, Daily',
    'Priority, P1',
  ]);
  const evening = heard('Swim at 8 tomorrow evening').join(', ');
  assert.equal(evening.match(/Time, 20:00/g)?.length, 1);
});
