import assert from 'node:assert/strict';
import test from 'node:test';
import { loadTaskParser } from '@tidynotebook/core';
import { madeMessage, noteTaskFields } from './make-note-tasks.ts';

const parser = await loadTaskParser();
const fields = (text: string) => {
  const { occurrenceId, ...rest } = noteTaskFields(
    text,
    parser,
    {
      instant: Date.parse('2026-11-30T20:00Z'),
      timeZone: 'UTC',
      dateOrder: 'dmy',
      members: [
        { name: 'Kim', accountId: 'kim', timeZone: 'Asia/Tokyo' },
        { name: 'Me', accountId: 'me', timeZone: 'UTC' },
      ],
    },
    'me',
  );
  assert.ok(occurrenceId);
  return rest;
};
const plain = {
  description: '',
  due: null,
  repeat: null,
  priority: 4,
  assigneeId: 'me',
};

await test('the words of a line set the fields of its task', () => {
  assert.deepEqual(fields('Call Bo'), { ...plain, title: 'Call Bo' });
  assert.deepEqual(fields('Call Bo tomorrow 2pm p1'), {
    ...plain,
    title: 'Call Bo',
    due: { date: '2026-12-01', time: '14:00' },
    priority: 1,
  });
  assert.deepEqual(fields('Call Bo every week'), {
    ...plain,
    title: 'Call Bo',
    due: { date: '2026-11-30' },
    repeat: {
      pattern: { frequency: 'weekly', weekdays: [1] },
      interval: 1,
      anchor: '2026-11-30',
    },
  });
});

await test('a time without a date is today for the person who gets the task', () => {
  assert.deepEqual(fields('Call Bo 11pm').due, {
    date: '2026-11-30',
    time: '23:00',
  });
  const forKim = fields('Call Bo 11pm +Kim');
  assert.equal(forKim.assigneeId, 'kim');
  assert.deepEqual(forKim.due, { date: '2026-12-01', time: '23:00' });
});

await test('no word of a line is lost', () => {
  assert.deepEqual(fields('Friday'), { ...plain, title: 'Friday' });
  const text = 'word '.repeat(300).trim();
  const long = fields(text);
  assert.equal(long.title.length <= 500, true);
  assert.equal(long.title.endsWith('…'), true);
  assert.equal(long.description, text);
});

await test('the message says what was added and what was there', () => {
  const one = { title: 'Call Bo', deadline: 'Tomorrow' };
  assert.equal(madeMessage([one], 0), 'Added "Call Bo". Deadline: Tomorrow.');
  assert.equal(
    madeMessage([{ ...one, deadline: '' }], 1),
    'Added "Call Bo". 1 line is a task already.',
  );
  assert.equal(
    madeMessage([one, one], 2),
    'Added 2 tasks. 2 lines are tasks already.',
  );
  assert.equal(madeMessage([], 1), 'This line is a task already.');
  assert.equal(madeMessage([], 3), 'These lines are tasks already.');
});
