import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import test from 'node:test';
import { taskCommandOf } from './tasks.ts';

const half = '\ud83d';
const replaced = '\ufffd';

await test('a new task keeps its words when one character cannot be stored', () => {
  const task = {
    id: randomUUID(),
    occurrenceId: randomUUID(),
    title: `Buy milk 🥛 ${half}`,
    description: `One\0two\n${half} three`,
    position: 'a0',
    mutationId: randomUUID(),
    deviceId: 'test',
    source: { key: `cut ${half}` },
  };
  assert.deepEqual(taskCommandOf('createTask', task), {
    kind: 'create',
    task: {
      ...task,
      title: `Buy milk 🥛 ${replaced}`,
      description: `One${replaced}two\n${replaced} three`,
      source: { key: `cut ${replaced}` },
    },
  });
});

await test('an edit keeps its words when one character cannot be stored', () => {
  const command = { kind: 'edit', fields: { title: `Call ${half}Ana` } };
  assert.deepEqual(
    taskCommandOf('updateTask', {
      mutationId: randomUUID(),
      deviceId: 'test',
      seenRevision: 2,
      command,
    }),
    {
      kind: 'edit',
      fields: { title: `Call ${replaced}Ana` },
      seenRevision: 2,
    },
  );
});
