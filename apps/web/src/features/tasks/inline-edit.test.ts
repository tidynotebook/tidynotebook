import assert from 'node:assert/strict';
import test from 'node:test';
import type { Task } from '@notesapp/core';
import {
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

await test('words of the saved title stay title text', () => {
  const saved = {
    title: 'Plan talk',
    parts: [{ kind: 'date', start: 5, end: 13 }],
    issues: [],
  };
  const savedLine = 'Plan tomorrow talk';
  assert.deepEqual(typedParts(saved, savedLine, saved, savedLine), {
    title: 'Plan tomorrow talk',
    parts: [],
    issues: [],
  });
  const line = 'Plan tomorrow talk p1';
  const parsed = {
    title: 'Plan talk',
    parts: [
      { kind: 'date', start: 5, end: 13 },
      { kind: 'priority', start: 19, end: 21 },
    ],
    issues: [],
  };
  assert.deepEqual(typedParts(parsed, line, saved, savedLine), {
    title: 'Plan tomorrow talk',
    parts: [{ kind: 'priority', start: 19, end: 21 }],
    issues: [],
  });
});
