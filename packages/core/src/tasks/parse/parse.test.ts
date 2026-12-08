import assert from 'node:assert/strict';
import test from 'node:test';
import { parseTaskInput, type TaskParseContext } from './parse.ts';
import { nextOccurrence } from '../repeat.ts';
const context: TaskParseContext = {
  instant: Date.parse('2026-11-30T10:00Z'),
  timeZone: 'UTC',
  dateOrder: 'dmy',
  members: [
    { name: 'Sam', accountId: 'sam' },
    { name: 'Sam Lee', accountId: 'sam-lee' },
  ],
};
const dates = [
  ['yesterday', '2026-11-29'],
  ['today', '2026-11-30'],
  ['tonight', '2026-11-30'],
  ['tomorrow', '2026-12-01'],
  ['Friday', '2026-12-04'],
  ['Monday', '2026-11-30'],
  ['next Friday', '2026-12-04'],
  ['next fri', '2026-12-04'],
  ['this Friday', '2026-12-04'],
  ['next Monday', '2026-12-07'],
  ['this Monday', '2026-11-30'],
  ['next week', '2026-12-07'],
  ['next month', '2026-12-01'],
  ['in 3 days', '2026-12-03'],
  ['5 Dec', '2026-12-05'],
  ['Dec 5', '2026-12-05'],
  ['2026-12-05', '2026-12-05'],
  ['30 Nov', '2026-11-30'],
  ['29 Nov', '2027-11-29'],
  ['03/04', '2027-04-03'],
] as const;
for (const [part, value] of dates)
  await test('date input ' + part, () => {
    assert.deepEqual(parseTaskInput('Pay rent ' + part, context), {
      title: 'Pay rent',
      issues: [],
      parts: [{ start: 9, end: 9 + part.length, kind: 'date', value }],
    });
  });
for (const [part, value] of [
  ['9am', '09:00'],
  ['9:30', '09:30'],
  ['14:00', '14:00'],
  ['noon', '12:00'],
  ['at 5pm', '17:00'],
] as const)
  await test('clock input ' + part, () =>
    assert.deepEqual(parseTaskInput('Call ' + part, context), {
      title: 'Call',
      issues: [],
      parts: [{ start: 5, end: 5 + part.length, kind: 'time', value }],
    }),
  );
const repeats = [
  ['every day', '2026-11-30', '2026-12-01'],
  ['every weekday', '2026-11-30', '2026-12-01'],
  ['every Monday and Thursday', '2026-11-30', '2026-12-03'],
  ['every 2 weeks', '2026-11-30', '2026-12-14'],
  ['every other day', '2026-11-30', '2026-12-02'],
  ['every 2nd Tuesday', '2026-12-08', '2027-01-12'],
  ['every last Friday', '2026-12-25', '2027-01-29'],
  ['every month on the 15th', '2026-12-15', '2027-01-15'],
  ['every year on 3 Mar', '2027-03-03', '2028-03-03'],
  ['every week until 1 Mar', '2026-11-30', '2026-12-07'],
] as const;
for (const [phrase, anchor, second] of repeats)
  await test('repeat input ' + phrase, () => {
    const parsed = parseTaskInput('Review ' + phrase, context);
    assert.equal(parsed.title, 'Review');
    assert.equal(parsed.parts.length, 1);
    const part = parsed.parts[0];
    assert.ok(part?.kind === 'repeat');
    assert.equal(part.start, 7);
    assert.equal(part.end, 7 + phrase.length);
    assert.equal(part.value.anchor, anchor);
    assert.equal(nextOccurrence(part.value, anchor, anchor), second);
  });
await test('member names use the longest match and preserve ambiguous or unknown names', () => {
  assert.equal(
    parseTaskInput('Meet +Sam Lee', context).parts[0]?.value,
    'sam-lee',
  );
  assert.equal(parseTaskInput('Meet +Friday', context).title, 'Meet +Friday');
  const ambiguous = parseTaskInput('Meet +Sam', {
    ...context,
    members: [...context.members, { name: 'Sam', accountId: 'other' }],
  });
  assert.equal(ambiguous.title, 'Meet +Sam');
  assert.deepEqual(ambiguous.issues, [
    {
      reason: 'ambiguous_member',
      start: 5,
      end: 9,
      accounts: ['sam', 'sam-lee', 'other'],
    },
  ]);
});
await test('member input accepts unique names and prefixes, including accents', () => {
  const people = {
    ...context,
    members: [
      { name: 'Priya Shah', accountId: 'priya' },
      { name: 'José Núñez', accountId: 'jose' },
      { name: 'ΚΩΣΤΑΣ', accountId: 'kostas' },
    ],
  };
  for (const [name, accountId] of [
    ['priya', 'priya'],
    ['pRi', 'priya'],
    ['Priya Sh', 'priya'],
    ['JOSÉ', 'jose'],
    ['Jose\u0301 Nu\u0301', 'jose'],
    ['ΚΩΣ', 'kostas'],
    ['κως', 'kostas'],
  ] as const) {
    assert.deepEqual(parseTaskInput(`Meet +${name}`, people), {
      title: 'Meet',
      parts: [
        { start: 5, end: 6 + name.length, kind: 'assignee', value: accountId },
      ],
      issues: [],
    });
  }
  assert.deepEqual(parseTaskInput('Meet +Priyanka', people), {
    title: 'Meet +Priyanka',
    parts: [],
    issues: [],
  });
  const multiple = {
    ...people,
    members: [...people.members, { name: 'Priya Sharma', accountId: 'other' }],
  };
  assert.deepEqual(parseTaskInput('Meet +Priya', multiple).issues, [
    {
      reason: 'ambiguous_member',
      start: 5,
      end: 11,
      accounts: ['priya', 'other'],
    },
  ]);
  assert.equal(
    parseTaskInput('Meet +Priya Shah', multiple).parts[0]?.value,
    'priya',
  );
});
await test('a member choice accepts only the selected match at its range', () => {
  const people = {
    ...context,
    members: [
      { name: 'Priya Rao', accountId: 'rao' },
      { name: 'Priya Shah', accountId: 'shah' },
    ],
  };
  const input = 'Meet +Priya';
  const choice = { start: 5, end: 11, accountId: 'shah' };
  assert.deepEqual(
    parseTaskInput(input, { ...people, assigneeChoices: [choice] }),
    {
      title: 'Meet',
      parts: [{ start: 5, end: 11, kind: 'assignee', value: 'shah' }],
      issues: [],
    },
  );
  for (const assigneeChoice of [
    { ...choice, accountId: 'someone-else' },
    { ...choice, start: 0 },
  ])
    assert.equal(
      parseTaskInput(input, { ...people, assigneeChoices: [assigneeChoice] })
        .issues[0]?.reason,
      'ambiguous_member',
    );
  assert.deepEqual(
    parseTaskInput(input + ' +Priya', {
      ...people,
      assigneeChoices: [choice, { start: 12, end: 18, accountId: 'rao' }],
    }).issues,
    [{ start: 12, end: 18, reason: 'conflict' }],
  );
});
await test('a date follows the assignee and account date order', () => {
  const west = {
    ...context,
    instant: Date.parse('2026-12-01T00:15Z'),
    members: [{ name: 'Kim', accountId: 'k', timeZone: 'America/New_York' }],
  };
  assert.equal(
    parseTaskInput('Call today +Kim', west).parts[0]?.value,
    '2026-11-30',
  );
  assert.equal(
    parseTaskInput('Call 03/04', { ...context, dateOrder: 'mdy' }).parts[0]
      ?.value,
    '2027-03-04',
  );
  assert.equal(
    parseTaskInput('Call Monday at 10am', context).parts[0]?.value,
    '2026-12-07',
  );
});
await test('elapsed hours cross midnight and both New York clock changes', () => {
  for (const [now, date, time] of [
    ['2026-12-02T03:00Z', '2026-12-02', '00:00'],
    ['2026-03-08T06:30Z', '2026-03-08', '04:30'],
    ['2026-11-01T04:30Z', '2026-11-01', '01:30'],
  ] as const) {
    assert.deepEqual(
      parseTaskInput('Call in 2 hours', {
        ...context,
        timeZone: 'America/New_York',
        instant: Date.parse(now),
      }).parts,
      [{ kind: 'relativeTime', start: 5, end: 15, value: { date, time } }],
    );
  }
});
await test('invalid parts remain literal and a conflict keeps the second date', () => {
  for (const text of [
    'Team Fridayish',
    'Call 31 Feb',
    'Call 2026-02-30',
    'Call 13pm',
  ])
    assert.deepEqual(parseTaskInput(text, context), {
      title: text,
      parts: [],
      issues: [],
    });
  const phrase = 'Review every 2nd Tuesday until 1 Dec';
  assert.equal(
    parseTaskInput(phrase, context).issues[0]?.reason,
    'invalid_repeat',
  );
  assert.equal(parseTaskInput(phrase, context).title, phrase);
  const conflict = parseTaskInput('Call today tomorrow', context);
  assert.equal(conflict.title, 'Call tomorrow');
  assert.equal(conflict.issues[0]?.reason, 'conflict');
});
await test('a possessive word stays title text', () => {
  for (const text of [
    "Plan tomorrow's talk",
    'Plan Friday’s demo',
    "Read today's notes",
  ])
    assert.deepEqual(parseTaskInput(text, context), {
      title: text,
      parts: [],
      issues: [],
    });
});
await test('a date beside a repeat rule starts the rule on that date', () => {
  for (const [text, date, rule] of [
    ['Run today 20:15 every day', '2026-11-30', { frequency: 'daily' }],
    ['Run every day today', '2026-11-30', { frequency: 'daily' }],
    ['Run every day tomorrow', '2026-12-01', { frequency: 'daily' }],
    [
      'Run next Friday every week',
      '2026-12-04',
      { frequency: 'weekly', weekdays: [5] },
    ],
    [
      'Pay 5 Dec every month',
      '2026-12-05',
      { frequency: 'monthly', on: { day: 5 } },
    ],
    [
      'Run every Friday today',
      '2026-12-04',
      { frequency: 'weekly', weekdays: [5] },
    ],
  ] as const) {
    const parsed = parseTaskInput(text, context);
    assert.equal(parsed.title, text.split(' ')[0], text);
    assert.deepEqual(parsed.issues, [], text);
    const repeat = parsed.parts.find((part) => part.kind === 'repeat');
    const due = parsed.parts.find((part) => part.kind === 'date');
    assert.ok(repeat?.kind === 'repeat' && due?.kind === 'date', text);
    assert.deepEqual(repeat.value.pattern, rule, text);
    assert.equal(repeat.value.anchor, date, text);
    assert.equal(due.value, date, text);
  }
  const twice = parseTaskInput('Run today tomorrow every day', context);
  assert.equal(twice.title, 'Run tomorrow');
  assert.equal(twice.issues[0]?.reason, 'conflict');
  const late = parseTaskInput('Run every day until 1 Dec 5 Dec', context);
  assert.equal(late.title, 'Run 5 Dec');
  assert.equal(late.issues[0]?.reason, 'conflict');
});
await test('literal ranges stay title text', () => {
  const text = 'Take a walk today next friday';
  assert.deepEqual(
    parseTaskInput(text, { ...context, literal: [{ start: 12, end: 17 }] }),
    {
      title: text.replace(' next friday', ''),
      parts: [{ start: 18, end: 29, kind: 'date', value: '2026-12-04' }],
      issues: [],
    },
  );
});

await test('a weekday with "this" moves on a week when its time has passed', () => {
  const friday = { ...context, instant: Date.parse('2026-12-04T18:00Z') };
  for (const text of ['Call this Friday 5pm', 'Call Friday 5pm']) {
    const due = parseTaskInput(text, friday).parts.find(
      (part) => part.kind === 'date',
    );
    assert.equal(due?.value, '2026-12-11', text);
  }
  const before = parseTaskInput('Call this Friday 7pm', friday).parts.find(
    (part) => part.kind === 'date',
  );
  assert.equal(before?.value, '2026-12-04');
});
await test('an end date before today is valid from an earlier start date', () => {
  const parsed = parseTaskInput(
    'Run 2026-11-27 every day until yesterday',
    context,
  );
  assert.deepEqual(parsed.issues, []);
  assert.equal(parsed.title, 'Run');
  const repeat = parsed.parts.find((part) => part.kind === 'repeat');
  assert.ok(repeat?.kind === 'repeat');
  assert.equal(repeat.value.anchor, '2026-11-27');
  assert.equal(repeat.value.until, '2026-11-29');
  assert.equal(
    parseTaskInput('Run every day until yesterday', context).issues[0]?.reason,
    'invalid_repeat',
  );
});
