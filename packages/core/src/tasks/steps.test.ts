import assert from 'node:assert/strict';
import test from 'node:test';
import { completeTask } from './complete.ts';
import { createTask } from './create.ts';
import { reopenTask } from './lifecycle.ts';
import { checkSteps, hasSteps, uncheckSteps } from './steps.ts';

const description = [
  'Bring [x] and `- [x]`',
  '- [x] Book the hall',
  '  * [ ] Ask Ana',
  '```',
  '1. [X] In a code block',
  '```',
  '- [x]No step',
].join('\n');
const unchecked = description
  .replace('- [x] Book', '- [ ] Book')
  .replace('[X]', '[ ]');

function example(repeats: boolean, words = description) {
  const result = createTask(
    {
      id: 'task',
      occurrenceId: 'ab9ed97a-8ab9-4c87-823e-007c533772e6',
      title: 'Plan the party',
      description: words,
      position: 'a',
      due: { date: '2026-11-10' },
      ...(repeats && {
        repeat: {
          pattern: { frequency: 'daily' },
          anchor: '2026-11-10',
          interval: 1,
        },
      }),
    },
    {
      workspaceId: 'workspace',
      role: 'owner',
      member: () => true,
      accountId: 'writer',
      clientId: null,
      grantId: null,
      automaticId: null,
    },
  );
  assert.ok(result.kind === 'created');
  return result.task;
}

function complete(task: ReturnType<typeof example>) {
  const result = completeTask(task, {
    occurrenceId: task.occurrenceId,
    completionId: 'first',
    accountId: 'writer',
    role: 'owner',
    at: '2026-11-10T10:00:00Z',
    today: '2026-11-10',
  });
  assert.ok(result.kind === 'completed');
  return result;
}

await test('each check goes and comes back, and no other text changes', () => {
  assert.deepEqual(uncheckSteps(description), {
    description: unchecked,
    checked: [0, 2],
  });
  assert.equal(
    checkSteps(unchecked, [0, 2]),
    description.replace('[X]', '[x]'),
  );
  assert.equal(
    checkSteps('- [ ] One\r\n- [ ] Two\r', [1, 9]),
    '- [ ] One\r\n- [x] Two\r',
  );
});

await test('the next occurrence starts with no checked step', () => {
  const done = complete(example(true));
  assert.equal(done.task.description, unchecked);
  assert.deepEqual(done.completion.checkedSteps, [0, 2]);
});

await test('the same completion a second time keeps the new checks', () => {
  const task = example(true);
  const done = complete(task);
  const later = { ...done.task, description };
  assert.deepEqual(
    completeTask(later, {
      occurrenceId: task.occurrenceId,
      completionId: 'first',
      accountId: 'writer',
      role: 'owner',
      at: '2026-11-10T10:00:00Z',
      today: '2026-11-10',
    }),
    { kind: 'unchanged' },
  );
});

await test('a to-do that is finished keeps its checks', () => {
  const done = complete(example(false));
  assert.equal(done.task.description, description);
  assert.ok(!('checkedSteps' in done.completion));
  assert.ok(
    !('checkedSteps' in complete(example(true, '- [ ] Open')).completion),
  );
});

await test('reopen brings the checks back, but not over a later edit', () => {
  const { task, completion } = complete(example(true));
  const reopened = (
    words: string,
    edited?: Parameters<typeof reopenTask>[4],
  ) => {
    const result = reopenTask(
      { ...task, description: words },
      completion,
      'first',
      'owner',
      edited,
    );
    assert.ok(result.kind === 'reopened');
    return result.task.description;
  };
  const restored = description.replace('[X]', '[x]');
  assert.equal(reopened(unchecked), restored);
  assert.equal(reopened(unchecked, { due: true }), restored);
  assert.equal(reopened(unchecked, { description: true }), unchecked);
  const checkedAgain = unchecked.replace('* [ ]', '* [x]');
  assert.equal(reopened(checkedAgain), checkedAgain);
});

await test('a box is a step in each list and in a code block', () => {
  for (const line of ['- [ ] One', '  * [x] One', '1. [ ] One', '- [X]'])
    assert.ok(hasSteps(`Words\n${line}`), line);
  assert.ok(hasSteps('```\n- [ ] One\n```'));
  for (const line of ['', 'One', '[ ] One', '- [] One', '- [x]One'])
    assert.ok(!hasSteps(line), line);
});
