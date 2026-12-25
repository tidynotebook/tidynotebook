import assert from 'node:assert/strict';
import test from 'node:test';
import { lineTask, type TypedLine } from './line-task.ts';
import { prepareTaskParser } from './parser.ts';

const base = {
  accountId: 'me',
  deviceId: 'device',
  timeZone: 'UTC',
  members: [
    { accountId: 'me', name: 'Mia', timeZone: 'UTC' },
    { accountId: 'sam', name: 'Sam', timeZone: 'Asia/Tokyo' },
  ],
};
/** A Friday. */
const instant = Date.parse('2026-12-25T20:00:00Z');
const taskOf = (line: string, more: Partial<TypedLine> = {}) =>
  lineTask({ line, description: '', day: '', instant, ...more }, base);

await prepareTaskParser();

await test('the words of a line give the same facts as the full editor', () => {
  const { title, due, priority, assigneeId } = taskOf(
    'Send report tomorrow p1 +Sam',
  );
  assert.deepEqual(
    { title, due, priority, assigneeId },
    {
      title: 'Send report',
      // It is Saturday in the time zone of Sam.
      due: { date: '2026-12-27' },
      priority: 1,
      assigneeId: 'sam',
    },
  );
});

await test('a time with no day is today, for the person who does the task', () => {
  assert.deepEqual(taskOf('Call at 23:00').due, {
    date: '2026-12-25',
    time: '23:00',
  });
  assert.deepEqual(taskOf('Call at 23:00 +Sam').due, {
    date: '2026-12-26',
    time: '23:00',
  });
});

await test('the day of the list is for a line with no day', () => {
  const day = '2026-12-31';
  assert.deepEqual(taskOf('Pay', { day }).due, { date: day });
  assert.deepEqual(taskOf('Pay tomorrow', { day }).due, { date: '2026-12-26' });
});

await test('a line with only a day keeps it as the name', () => {
  const { title, due } = taskOf(' Friday ');
  assert.equal(title, 'Friday');
  assert.equal(due, null);
});

await test('the description stays as the person typed it', () => {
  assert.equal(
    taskOf('Pay', { description: 'two\nlines tomorrow' }).description,
    'two\nlines tomorrow',
  );
});
