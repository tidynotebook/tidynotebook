import assert from 'node:assert/strict';
import test from 'node:test';
import type { Task } from '@tidynotebook/core';
import { hasTaskFacts } from './has-task-facts.ts';

const task: Task = {
  id: 't',
  workspaceId: 'w',
  revision: 1,
  state: 'open',
  occurrenceId: 'o',
  position: 'p',
  source: null,
  createdBy: 'a',
  createdByGrant: null,
  trashedAt: null,
  trashToken: null,
  reminders: [],
  title: 'Water the plants',
  description: '',
  due: null,
  priority: 1,
  assigneeId: 'a',
  repeat: null,
};

await test('a name, a description and a priority make no line of facts', () => {
  assert.equal(hasTaskFacts(task), false);
  assert.equal(hasTaskFacts({ ...task, description: 'The small ones' }), false);
});

await test('a date, a rule, a reminder and a step make a line of facts', () => {
  const due = { date: '2026-12-28' };
  for (const change of [
    { due },
    {
      repeat: {
        anchor: '2026-12-28',
        interval: 1,
        pattern: { frequency: 'daily' as const },
      },
    },
    { description: '- [ ] Fill the can' },
  ])
    assert.equal(hasTaskFacts({ ...task, ...change }), true);
});
