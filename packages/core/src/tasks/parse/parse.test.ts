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
// The reference day is Monday 30 November 2026, 10:00.
const phrases = [
  ['Submit report by Friday', 'Submit report', '2026-12-04'],
  ['Submit report due on the 3rd at 5pm', 'Submit report', '2026-12-03 17:00'],
  ['Prepare weekly review for Friday', 'Prepare weekly review', '2026-12-04'],
  ['Call by 5pm on Friday', 'Call', '2026-12-04 17:00'],
  ['Call tmrw', 'Call', '2026-12-01'],
  ['Call the day after tomorrow', 'Call', '2026-12-02'],
  ['Call Thurs', 'Call', '2026-12-03'],
  ['Pay December 1st', 'Pay', '2026-12-01'],
  ['Pay the 5th of December', 'Pay', '2026-12-05'],
  ['Pay Dec 5, 2027', 'Pay', '2027-12-05'],
  ['Pay 05/12/2026', 'Pay', '2026-12-05'],
  ['Pay 5.12.2026', 'Pay', '2026-12-05'],
  ['Meet in a week', 'Meet', '2026-12-07'],
  ['Meet in two weeks', 'Meet', '2026-12-14'],
  ['Meet in 3 months', 'Meet', '2027-02-28'],
  ['Meet 3 days from now', 'Meet', '2026-12-03'],
  ['Meet a week from Friday', 'Meet', '2026-12-11'],
  ['Meet Wednesday next week', 'Meet', '2026-12-09'],
  ['Hike this weekend', 'Hike', '2026-12-05'],
  ['Hike next weekend', 'Hike', '2026-12-12'],
  ['Close the books at the end of the month', 'Close the books', '2026-11-30'],
  ['Dentist tomorrow at 9', 'Dentist', '2026-12-01 09:00'],
  ['Dentist tomorrow at 5', 'Dentist', '2026-12-01 17:00'],
  ['Dentist tomorrow at 05:00', 'Dentist', '2026-12-01 05:00'],
  ['Dentist tomorrow 9.30 a.m.', 'Dentist', '2026-12-01 09:30'],
  ['Dentist tomorrow morning', 'Dentist', '2026-12-01 09:00'],
  ['Dentist at 8 tomorrow evening', 'Dentist', '2026-12-01 20:00'],
  ['Dinner tonight at 8', 'Dinner', '2026-11-30 20:00'],
  ['Dinner this evening', 'Dinner', '2026-11-30 19:00'],
  ['Call in half an hour', 'Call', '2026-11-30 10:30'],
  ['Pay rent, tomorrow', 'Pay rent', '2026-12-01'],
  ['Read "The Day After Tomorrow"', 'Read "The Day After Tomorrow"', ''],
  ['Meet Tuesday 3-4pm', 'Meet 3-4pm', '2026-12-01'],
  ['Dinner Sun evening at 7', 'Dinner', '2026-12-06 19:00'],
  ['Church Sun morning', 'Church', '2026-12-06 09:00'],
  ['Brunch on Sun with Bo', 'Brunch with Bo', '2026-12-06'],
  ['Cut costs by 10% by Friday', 'Cut costs by 10%', '2026-12-04'],
  ['Raise budget by 20 tomorrow', 'Raise budget by 20', '2026-12-01'],
  ['Dinner tomorrow at 19', 'Dinner', '2026-12-01 19:00'],
  ['Party tonight at 12', 'Party at 12', '2026-11-30'],
  ['Party tonight at 1am', 'Party at 1am', '2026-11-30'],
  ['Pack tonight at 05:00', 'Pack at 05:00', '2026-11-30'],
  ['Party tonight at 8:30', 'Party', '2026-11-30 20:30'],
  ['Dinner tomorrow evening at 12', 'Dinner evening at 12', '2026-12-01'],
  [
    'Dentist tomorrow at 9, bring notes',
    'Dentist, bring notes',
    '2026-12-01 09:00',
  ],
  ['Meet in a day', 'Meet', '2026-12-01'],
  ['Call Bo Tomorrow Morning', 'Call Bo', '2026-12-01 09:00'],
  ['Lunch @Friday', 'Lunch', '2026-12-04'],
  ['Call Mum. Tomorrow', 'Call Mum.', '2026-12-01'],
  ['Submit Report By Friday', 'Submit Report', '2026-12-04'],
  ['CALL BO TOMORROW', 'CALL BO', '2026-12-01'],
] as const;
function assertDue(text: string, title: string, due: string) {
  const { parts, issues, ...parsed } = parseTaskInput(text, context);
  const day = parts.find((part) => part.kind === 'date')?.value;
  const time = parts.find((part) => part.kind === 'time')?.value;
  const relative = parts.find((part) => part.kind === 'relativeTime')?.value;
  assert.equal(parsed.title, title);
  assert.deepEqual(issues, []);
  assert.equal(
    [relative?.date ?? day, relative?.time ?? time]
      .filter((value) => typeof value === 'string')
      .join(' '),
    due,
  );
}
for (const [text, title, due] of phrases)
  await test('phrase ' + text, () => assertDue(text, title, due));
// Quick add read these before it knew more words. They must not change.
const readBefore = [
  ['Buy Milk Tomorrow', 'Buy Milk', '2026-12-01'],
  ['Call Bo Today', 'Call Bo', '2026-11-30'],
  ['Pay Rent Next Friday', 'Pay Rent', '2026-12-04'],
  ['Friday At Noon', '', '2026-12-04 12:00'],
  ['Read the report in 2 hours', 'Read the report', '2026-11-30 12:00'],
  ['Learn Spanish in 30 days', 'Learn Spanish', '2026-12-30'],
  ['Pay 5/12 rent', 'Pay rent', '2026-12-05'],
  ['12/3 pay Bo', 'pay Bo', '2027-03-12'],
  ['Lunch next Sun with Mum', 'Lunch with Mum', '2026-12-06'],
  ['Lunch Sun with Mum', 'Lunch with Mum', '2026-12-06'],
  ['Lunch Sun, bring wine', 'Lunch, bring wine', '2026-12-06'],
  ['Report looks good Friday', 'Report looks good', '2026-12-04'],
] as const;
for (const [text, title, due] of readBefore)
  await test('`main` reads this: ' + text, () => assertDue(text, title, due));
const names = [
  'Cut costs by 10%',
  'Cut costs by 10 %',
  'Buy at 10,000',
  'Look at 4-page draft',
  'Arrive at 7-Eleven',
  'Sell at 5€',
  'Sell at 5 €',
  'Print at 16:9',
  'Reduce by 2.5',
  'Divide 12 by 4',
  'Raise budget by 20',
  'Keep fridge at 4',
  'Cap spend at 5.50',
  'Set the oven at 200',
  'Meet at 5 Guys',
  'Sync bi-weekly',
  'Sync twice weekly',
  'Take pills 3 times daily',
  'Read Entertainment Weekly',
  'Switch Netflix from monthly to yearly',
  'Compare weekly and monthly plans',
  'Write the daily report',
  'Weekly report',
  'Send a weekly summary',
  'Work on the weekend plan',
  'Plan next weekend trip',
  'Each day counts poster',
  'Give each week a theme',
  'Raise the price of each month',
  'Read SQL in 10 minutes',
  'Call in 45 min',
  'Install 10.4.2025 build',
  'Offer 24/7 support',
  'Watch This Morning',
  'Watch This Morning at 8',
  'Plan the Black Friday sale',
  'Buy sun cream',
  'Buy sun-dried tomatoes',
  'Draw the sun and the moon',
  'Draw the sun, the moon',
  'Look at the sun',
  'Update the sat nav',
  'Open Mon-Fri',
  'Renew today.com',
  'Post #friday picture',
  'Read non-daily news',
  'Meet on the 1st floor',
  'Clean the 1st and 2nd floor',
  'Write end of month report',
  'Out until Friday',
  'Make every second count',
] as const;
for (const text of names)
  await test('stays a name: ' + text, () =>
    assert.deepEqual(parseTaskInput(text, context), {
      title: text,
      parts: [],
      issues: [],
    }),
  );
const rules = [
  ['daily', { frequency: 'daily' }, 1, '2026-11-30'],
  ['every three days', { frequency: 'daily' }, 3, '2026-11-30'],
  [
    'every Mon, Wed and Fri',
    { frequency: 'weekly', weekdays: [1, 3, 5] },
    1,
    '2026-11-30',
  ],
  [
    'every other Friday',
    { frequency: 'weekly', weekdays: [5] },
    2,
    '2026-12-04',
  ],
  [
    'every 2 weeks on Sunday',
    { frequency: 'weekly', weekdays: [7] },
    2,
    '2026-12-06',
  ],
  ['every weekend', { frequency: 'weekly', weekdays: [6] }, 1, '2026-12-05'],
  ['each week', { frequency: 'weekly', weekdays: [1] }, 1, '2026-11-30'],
  [
    'on the 1st of each month',
    { frequency: 'monthly', on: { day: 1 } },
    1,
    '2026-12-01',
  ],
  [
    'on the 1st of every month',
    { frequency: 'monthly', on: { day: 1 } },
    1,
    '2026-12-01',
  ],
  [
    'on the last Friday of every 2 months',
    { frequency: 'monthly', on: { ordinal: 'last', weekday: 5 } },
    2,
    '2026-12-25',
  ],
  [
    'monthly on the last day',
    { frequency: 'monthly', on: { day: 'last' } },
    1,
    '2026-11-30',
  ],
  ['every 15th', { frequency: 'monthly', on: { day: 15 } }, 1, '2026-12-15'],
  [
    'every last day of the month',
    { frequency: 'monthly', on: { day: 'last' } },
    1,
    '2026-11-30',
  ],
  [
    'every first Monday of the month',
    { frequency: 'monthly', on: { ordinal: 1, weekday: 1 } },
    1,
    '2026-12-07',
  ],
  ['every quarter', { frequency: 'monthly', on: { day: 30 } }, 3, '2026-11-30'],
] as const;
for (const [text, pattern, interval, anchor] of rules)
  await test('repeat phrase ' + text, () => {
    const parsed = parseTaskInput('Water plants ' + text, context);
    assert.equal(parsed.title, 'Water plants');
    assert.deepEqual(
      parsed.parts.map((part) => part.value),
      [{ pattern, interval, anchor }],
    );
  });
await test('a repeat rule keeps its days beside other words', () => {
  const weekly = (...weekdays: number[]) => ({ frequency: 'weekly', weekdays });
  const monthly = { frequency: 'monthly', on: { day: 15 } };
  for (const [text, title, pattern, time] of [
    ['Pay Rent Every Friday', 'Pay Rent', weekly(5), undefined],
    ['Every month on the 15th pay rent', 'pay rent', monthly, undefined],
    ['Call each Friday morning', 'Call', weekly(5), '09:00'],
    ['Call each Monday and Thursday morning', 'Call', weekly(1, 4), '09:00'],
    [
      'Take pills daily with food',
      'Take pills with food',
      { frequency: 'daily' },
      undefined,
    ],
  ] as const) {
    const parsed = parseTaskInput(text, context);
    assert.equal(parsed.title, title);
    const repeat = parsed.parts.find((part) => part.kind === 'repeat');
    assert.deepEqual(repeat?.value.pattern, pattern, text);
    assert.equal(
      parsed.parts.find((part) => part.kind === 'time')?.value,
      time,
    );
  }
});
await test('the end of a repeat rule can stand apart from the rule', () => {
  for (const [text, until] of [
    ['Swim every day at 8 until 1 Jan', '2027-01-01'],
    ['Swim every morning at 8 for 2 weeks', '2026-12-14'],
  ] as const) {
    const { title, parts, issues } = parseTaskInput(text, context);
    assert.equal(title, 'Swim');
    assert.deepEqual(issues, []);
    for (const part of parts)
      if (part.kind === 'repeat') assert.equal(part.value.until, until);
      else assert.deepEqual([part.kind, part.value], ['time', '08:00']);
    assert.equal(parts.length, 3);
  }
});
await test('a date beside words that another part reads is not hidden', () => {
  const values = (text: string) =>
    parseTaskInput(text, context).parts.map((part) =>
      part.kind === 'repeat' ? part.value.until : part.value,
    );
  assert.equal(
    parseTaskInput('Swim every Friday next week', context).title,
    'Swim',
  );
  assert.deepEqual(values('Swim every Friday next week'), [
    undefined,
    '2026-12-11',
  ]);
  assert.deepEqual(values('Swim every day for 1 week from tomorrow'), [
    '2026-12-07',
    '2026-12-07',
    '2026-12-01',
  ]);
});
await test('a long line is read only to its limit', () => {
  const text = 'tomorrow morning '.repeat(2500) + 'today';
  const { title, issues } = parseTaskInput(text, context);
  assert.ok(title.endsWith('tomorrow morning today'));
  assert.ok(issues.length < 200);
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

await test('a repeat rule starts at the first time that is not over', () => {
  // 30 November 2026 is a Monday.
  const evening = { ...context, instant: Date.parse('2026-11-30T19:00Z') };
  for (const [text, first] of [
    ['Vitamins daily at 8am', '2026-12-01'],
    ['Vitamins every day at 7pm', '2026-12-01'],
    ['Vitamins daily at 8pm', '2026-11-30'],
    ['Vitamins daily', '2026-11-30'],
    ['Vitamins today every day at 8am', '2026-11-30'],
    ['Vitamins every 3 days at 8am', '2026-12-01'],
    ['Vitamins every morning for 2 days', '2026-12-01'],
    ['Report every weekday at 8am', '2026-12-01'],
    ['Report every Monday at 8am', '2026-12-07'],
    ['Report every Tuesday at 8am', '2026-12-01'],
    ['Rent every month on the 30th at 8am', '2026-12-30'],
  ] as const) {
    const { parts, issues } = parseTaskInput(text, evening);
    assert.deepEqual(issues, [], text);
    const repeat = parts.find((part) => part.kind === 'repeat');
    assert.ok(repeat?.kind === 'repeat', text);
    assert.equal(repeat.value.anchor, first, text);
    if (text.includes('for 2 days'))
      assert.equal(repeat.value.until, '2026-12-02');
  }
});

await test('the first time of a repeat rule is in the time zone of the assignee', () => {
  const zoned = {
    ...context,
    instant: Date.parse('2026-11-30T12:00Z'),
    timeZone: 'UTC',
    members: [{ name: 'Kim', accountId: 'kim', timeZone: 'Asia/Tokyo' }],
  };
  for (const [text, first] of [
    ['Vitamins daily at 8pm', '2026-11-30'],
    ['Vitamins daily at 8pm +Kim', '2026-12-01'],
  ] as const) {
    const repeat = parseTaskInput(text, zoned).parts.find(
      (part) => part.kind === 'repeat',
    );
    assert.equal(repeat?.kind === 'repeat' && repeat.value.anchor, first, text);
  }
});
