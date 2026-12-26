import assert from 'node:assert/strict';
import test from 'node:test';
import { dailyNotePath, defaultDailyNoteSettings } from '@tidynotebook/core';
import { wantsDailyTemplate } from './daily-template-hint.ts';

const day = (number: number) => ({
  path: dailyNotePath(
    { year: 2026, month: 12, day: number },
    defaultDailyNoteSettings,
  ),
});
const plain = [{ path: 'Plan.md' }, { path: 'Work/Budget.md' }];

await test('the hint waits for three daily notes', () => {
  const wants = (days: readonly number[]) =>
    wantsDailyTemplate([...plain, ...days.map(day)], defaultDailyNoteSettings);
  assert.equal(wants([]), false);
  assert.equal(wants([1, 2]), false);
  assert.equal(wants([1, 2, 3]), true);
  assert.equal(wants([1, 2, 3, 4]), true);
});

await test('a chosen template gives no hint, also when its note is gone', () => {
  assert.equal(
    wantsDailyTemplate([1, 2, 3].map(day), {
      ...defaultDailyNoteSettings,
      templateFileId: 'gone',
    }),
    false,
  );
});
