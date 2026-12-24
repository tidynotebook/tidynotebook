import assert from 'node:assert/strict';
import test from 'node:test';
import { loadTaskParser } from '@tidynotebook/core';
import { taskTitleMatches } from './task-title-matches.ts';

const parser = await loadTaskParser();
for (const [line, expected] of [
  [
    'Review the budget every 2nd tuesday at 10am p2',
    ['every 2nd tuesday', 'at 10am', 'p2'],
  ],
  ['Pay the parking fine fri 6pm p1', ['fri 6pm', 'p1']],
  ['Call fri before lunch at 6pm', ['fri', 'at 6pm']],
  ['Read every morning', ['every morning']],
  ['Read every day at 6pm', ['every day', 'at 6pm']],
  ['Review the budget', []],
] as const) {
  await test(line, () => {
    const { parts } = parser.parseTaskInput(line, {
      instant: Date.UTC(2026, 11, 1),
      timeZone: 'UTC',
      dateOrder: 'dmy',
      members: [],
    });
    assert.deepEqual(
      taskTitleMatches(line, parts).map(({ start, end }) =>
        line.slice(start, end),
      ),
      expected,
    );
  });
}
