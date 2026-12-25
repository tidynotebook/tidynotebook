import assert from 'node:assert/strict';
import test from 'node:test';
import { completeTask } from './complete.ts';
import { createTask } from './create.ts';
import { completionFields, reopenTask } from './lifecycle.ts';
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

function reopen(
  { task, completion }: ReturnType<typeof complete>,
  edited?: Parameters<typeof reopenTask>[4],
) {
  return reopenTask(task, completion, completion.id, 'owner', edited);
}

await test('a completion and a reopen give the first text back', () => {
  const task = example(true, '- [x] One\n- [ ] Two\n- [x] Three');
  const back = reopen(complete(task));
  assert.ok(back.kind === 'reopened');
  assert.equal(back.task.description, task.description);
  assert.deepEqual(back.task.due, task.due);
  assert.equal(back.task.occurrenceId, task.occurrenceId);
});

await test('a new step at the top gets no check of another step', () => {
  const done = complete(example(true, '- [x] One\n- [ ] Two\n- [x] Three'));
  const words = '- [ ] Zero\n- [ ] One\n- [ ] Two\n- [ ] Three';
  const back = reopen(
    { ...done, task: { ...done.task, description: words } },
    { description: true },
  );
  assert.ok(back.kind === 'reopened');
  assert.equal(back.task.description, words);
});

await test('each of two completions keeps its own checks', () => {
  const first = complete(example(true, '- [x] One\n- [ ] Two'));
  const second = complete({
    ...first.task,
    description: '- [ ] One\n- [x] Two',
  });
  assert.deepEqual(first.completion.checkedSteps, [0]);
  assert.deepEqual(second.completion.checkedSteps, [1]);
  const back = reopen(second);
  assert.ok(back.kind === 'reopened');
  assert.equal(back.task.description, '- [ ] One\n- [x] Two');
});

await test('the last date of a repeating to-do keeps its checks', () => {
  const task = example(true);
  assert.ok(task.repeat);
  const done = complete({
    ...task,
    repeat: { ...task.repeat, until: '2026-11-10' },
  });
  assert.equal(done.task.state, 'completed');
  assert.equal(done.task.description, description);
  assert.equal(done.completion.checkedSteps, undefined);
});

await test('a to-do in Trash keeps its open steps and its completion', () => {
  const done = complete(example(true));
  const trashed = { ...done.task, trashedAt: '2026-11-10T11:00:00Z' };
  assert.deepEqual(reopen({ ...done, task: trashed }), {
    kind: 'refused',
    reason: 'trashed',
  });
});

await test('a new date counts as a change of the steps, also with no check', () => {
  const fields = (task: ReturnType<typeof example>) => {
    const done = complete(task);
    const back = reopen(done);
    assert.ok(back.kind === 'reopened');
    return [
      completionFields(task, done.task),
      completionFields(done.task, back.task),
    ].map((names) => names.includes('description'));
  };
  assert.deepEqual(fields(example(true)), [true, true]);
  assert.deepEqual(fields(example(true, '- [ ] One')), [true, true]);
  assert.deepEqual(fields(example(true, 'Words')), [false, false]);
  assert.deepEqual(fields(example(false)), [false, false]);
});

await test('checks that come back on a moved date count as a change', () => {
  const done = complete(example(true));
  const moved = { ...done.task, due: { date: '2026-12-01' } };
  const back = reopen({ ...done, task: moved }, { due: true });
  assert.ok(back.kind === 'reopened');
  assert.equal(back.task.occurrenceId, moved.occurrenceId);
  assert.ok(completionFields(moved, back.task).includes('description'));
});
