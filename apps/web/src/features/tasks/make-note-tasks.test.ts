import assert from 'node:assert/strict';
import test from 'node:test';
import { loadTaskParser } from '@tidynotebook/core';
import { madeMessage, noteTaskFields, noteTaskKey } from './make-note-tasks.ts';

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

await test('a long name never ends with half of a character', () => {
  const lone =
    /[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/;
  for (const space of [498, 499, 500]) {
    const { title, description } = fields('a'.repeat(space) + '😀 and more');
    assert.equal(title.length <= 500, true);
    assert.doesNotMatch(title, lone);
    assert.equal(description?.endsWith('😀 and more'), true);
  }
  for (const space of [9998, 9999])
    assert.doesNotMatch(
      fields('a'.repeat(space) + '😀 and more').description ?? '',
      lone,
    );
  assert.equal(fields('Call \uD83D Bo\0').title, 'Call \uFFFD Bo');
});

await test('the description keeps the line when words follow a date', () => {
  const concert = 'Buy tickets for the Friday concert';
  assert.deepEqual(fields(concert), {
    ...plain,
    title: 'Buy tickets for the concert',
    description: concert,
    due: { date: '2026-12-04' },
  });
  const meet = 'Meet at 21:30 or 22:00';
  assert.equal(fields(meet).due?.time, '21:30');
  assert.equal(fields(meet).description, meet);
  assert.equal(fields('Call Bo tomorrow 2pm p1.').description, '');
});

await test('a day or a time in the past is no deadline and stays in the name', () => {
  for (const text of [
    'Decided on 3 June 2025 to stop',
    'Meeting yesterday with Bo',
    'Standup today at 09:15 with Bo',
    'Meet at 10:30 or 11:00',
  ])
    assert.deepEqual(fields(text), { ...plain, title: text }, text);
  assert.deepEqual(fields('Decided on 3 June 2025 p1'), {
    ...plain,
    title: 'Decided on 3 June 2025',
    priority: 1,
  });
});

await test('a repeat starts tomorrow when its time has passed today', () => {
  const { title, due, repeat } = fields('Water plants every day at 8am');
  assert.equal(title, 'Water plants');
  assert.deepEqual(due, { date: '2026-12-01', time: '08:00' });
  assert.deepEqual(repeat?.pattern, { frequency: 'daily' });
});

await test('a line is the same task with the same name, deadline and rule', () => {
  const key = (text: string) => noteTaskKey(fields(text));
  assert.equal(key('Call Bo on Monday'), key('Call Bo monday'));
  assert.notEqual(key('Call Bo on Monday'), key('Call Bo on Thursday'));
  assert.notEqual(key('Call Bo tomorrow'), key('Call Bo tomorrow 9am'));
  assert.notEqual(key('Call Bo every week'), key('Call Bo every 2 weeks'));
  const weekly = fields('Call Bo every week');
  assert.ok(weekly.repeat);
  const { anchor, interval, pattern } = weekly.repeat;
  assert.equal(
    noteTaskKey({
      title: weekly.title,
      due: { date: '2026-12-07' },
      repeat: { interval, pattern, anchor },
    }),
    key('Call Bo every week'),
  );
});

await test('the message says what was added and what was there', () => {
  const one = { title: 'Call Bo', deadline: 'Tomorrow' };
  assert.equal(madeMessage([one], 0), 'Added "Call Bo". Deadline: Tomorrow.');
  assert.equal(
    madeMessage([{ ...one, deadline: '' }], 1),
    'Added "Call Bo". 1 line is a task already.',
  );
  assert.equal(
    madeMessage([{ title: 'a'.repeat(300), deadline: '' }], 0),
    `Added "${'a'.repeat(80)}…".`,
  );
  assert.equal(
    madeMessage([one, one], 2),
    'Added 2 tasks. 2 lines are tasks already.',
  );
  assert.equal(madeMessage([], 1), 'This line is a task already.');
  assert.equal(madeMessage([], 3), 'These lines are tasks already.');
});
