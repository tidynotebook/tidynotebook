import assert from 'node:assert/strict';
import test from 'node:test';
import {
  loadTaskParser,
  type InputRange,
  type Task,
  type TaskParseContext,
} from '@tidynotebook/core';
import {
  editsChangedField,
  keptRanges,
  rollPastWeekday,
  keptFields,
  keptWords,
  taskEditFields,
  typedParts,
  type TaskRowFields,
} from './inline-edit.ts';

const task: Task = {
  id: 't',
  workspaceId: 'w',
  revision: 3,
  state: 'open',
  occurrenceId: 'o',
  position: 'p',
  source: null,
  createdBy: 'a',
  createdByGrant: null,
  trashedAt: null,
  trashToken: null,
  reminders: [],
  title: 'Take a walk',
  description: '',
  due: { date: '2026-12-07', time: '20:15' },
  priority: 3,
  assigneeId: 'a',
  repeat: {
    anchor: '2026-12-07',
    interval: 1,
    pattern: { frequency: 'daily' },
  },
};

const same: TaskRowFields = {
  title: 'Take a walk',
  description: '',
  due: { time: '20:15', date: '2026-12-07' },
  priority: 3,
  assigneeId: 'a',
  repeat: {
    pattern: { frequency: 'daily' },
    interval: 1,
    anchor: '2026-12-07',
  },
};

await test('an unchanged row sends no edit', () => {
  assert.equal(taskEditFields(task, same), undefined);
  assert.equal(
    taskEditFields(task, { ...same, title: ' Take a walk ' }),
    undefined,
  );
  const spaced = { ...task, title: '  Take a walk  ' };
  assert.deepEqual(
    taskEditFields(spaced, {
      ...same,
      title: spaced.title,
      description: 'Park',
    }),
    { description: 'Park' },
  );
});

await test('the edit holds only the changed fields', () => {
  assert.deepEqual(
    taskEditFields(task, {
      ...same,
      title: 'Take a long walk',
      due: { date: '2026-12-08', time: '20:15' },
    }),
    { title: 'Take a long walk', due: { date: '2026-12-08', time: '20:15' } },
  );
  assert.deepEqual(taskEditFields(task, { ...same, assigneeId: '' }), {
    assigneeId: null,
  });
  assert.deepEqual(taskEditFields(task, { ...same, repeat: null, due: null }), {
    due: null,
    repeat: null,
  });
});

await test('an empty title keeps the saved title', () => {
  assert.deepEqual(
    taskEditFields(task, { ...same, title: '  ', priority: 1 }),
    {
      priority: 1,
    },
  );
});

const context: TaskParseContext = {
  instant: Date.parse('2026-11-30T10:00Z'),
  timeZone: 'UTC',
  dateOrder: 'dmy',
  members: [],
};
const parser = await loadTaskParser();
const parse = (text: string, literal: readonly InputRange[]) =>
  parser.parseTaskInput(text, { ...context, literal });

await test('words of the saved title stay title text', () => {
  const saved = 'Plan tomorrow talk';
  assert.deepEqual(typedParts(parse, saved, saved), {
    title: saved,
    parts: [],
    issues: [],
  });
  assert.deepEqual(typedParts(parse, saved + ' p1', saved), {
    title: saved,
    parts: [{ kind: 'priority', start: 19, end: 21, value: 1 }],
    issues: [],
  });
});

await test('a saved word does not block a newly typed part', () => {
  const saved = 'Take a walk today';
  assert.deepEqual(typedParts(parse, saved + ' next friday', saved), {
    title: saved,
    parts: [{ kind: 'date', start: 18, end: 29, value: '2026-12-04' }],
    issues: [],
  });
  const conflict = typedParts(parse, saved + ' tomorrow friday', saved);
  assert.equal(conflict.title, saved + ' friday');
  assert.deepEqual(
    conflict.issues.map((issue) => issue.reason),
    ['conflict'],
  );
});

await test('a typed word before a saved word of the same kind is a new part', () => {
  const saved = 'Call today';
  const parsed = typedParts(parse, 'today ' + saved, saved);
  assert.equal(parsed.title, saved);
  assert.deepEqual(parsed.parts, [
    { kind: 'date', start: 0, end: 5, value: '2026-11-30' },
  ]);
  const extended = typedParts(parse, 'Call next friday', 'Call friday');
  assert.equal(extended.title, 'Call');
  assert.deepEqual(
    extended.parts.map((part) => part.kind),
    ['date'],
  );
});

await test('a saved word stays title text when the person changes text on both sides', () => {
  const saved = 'Call tomorrow';
  const parsed = typedParts(parse, 'Please Call tomorrow now', saved);
  assert.equal(parsed.title, 'Please Call tomorrow now');
  assert.deepEqual(parsed.parts, []);
});

await test('a typed weekday with a kept time that passed moves on a week', () => {
  const now = { date: '2026-12-04', time: '18:00' };
  assert.equal(
    rollPastWeekday('this Friday', '2026-12-04', '17:00', now),
    '2026-12-11',
  );
  assert.equal(
    rollPastWeekday('Friday', '2026-12-04', '18:00', now),
    '2026-12-11',
  );
  assert.equal(
    rollPastWeekday('Friday', '2026-12-04', '19:00', now),
    '2026-12-04',
  );
  assert.equal(
    rollPastWeekday('next Friday', '2026-12-11', '17:00', now),
    '2026-12-11',
  );
  assert.equal(
    rollPastWeekday('today', '2026-12-04', '17:00', now),
    '2026-12-04',
  );
});

await test('a saved word stays title text when a new word shares its letters', () => {
  const parsed = typedParts(parse, 'Call together today', 'Call today');
  assert.equal(parsed.title, 'Call together today');
  assert.deepEqual(parsed.parts, []);
});

await test('a saved word stays title text when punctuation is added beside it', () => {
  const parsed = typedParts(parse, 'Call today!', 'Call today');
  assert.equal(parsed.title, 'Call today!');
  assert.deepEqual(parsed.parts, []);
});

await test('a newer task meets a draft only on the same field', () => {
  const renamed = { ...task, revision: 4, title: 'Take a long walk' };
  assert.equal(editsChangedField({ title: 'Walk' }, task, renamed), true);
  assert.equal(
    editsChangedField({ description: 'Park' }, task, renamed),
    false,
  );
  assert.equal(editsChangedField({}, task, renamed), false);
  const reminded: Task = {
    ...task,
    revision: 4,
    reminders: [{ kind: 'relative', id: 'r', minutes: 5 }],
  };
  assert.equal(editsChangedField({ due: null }, task, reminded), false);
  assert.equal(
    editsChangedField({ repeat: null }, task, { ...task, repeat: null }),
    true,
  );
});

await test('words kept as text stay so until an edit changes them', () => {
  const line = 'Watch Friday Night Lights';
  const kept = [{ start: 6, end: 12 }];
  assert.deepEqual(keptRanges(kept, line, line + ' tomorrow'), kept);
  assert.deepEqual(keptRanges(kept, line, 'Re' + line), [
    { start: 8, end: 14 },
  ]);
  assert.deepEqual(keptRanges(kept, line, 'Watch Frida Night Lights'), []);
});

await test('the words of an open editor stay as typed', () => {
  assert.equal(keptFields(task, task.title, undefined), undefined);
  assert.equal(keptFields(task, '  ', undefined), undefined);
  assert.deepEqual(keptFields(task, task.title, { description: 'Bring it' }), {
    description: 'Bring it',
  });
  assert.deepEqual(
    keptFields(task, 'Take a walk tomorrow ', {
      title: 'Take a walk',
      due: { date: '2026-08-02' },
    }),
    { title: 'Take a walk tomorrow', due: { date: '2026-08-02' } },
  );
});

await test('the words of an open new task stay, also with no name', () => {
  assert.equal(keptWords(' ', '\n'), undefined);
  assert.deepEqual(keptWords('Buy milk today', ''), {
    title: 'Buy milk today',
    description: '',
  });
  assert.deepEqual(keptWords('', 'Two litres'), {
    title: 'New task',
    description: 'Two litres',
  });
});
