import assert from 'node:assert/strict';
import test from 'node:test';
import { createTask } from './create.ts';
import { taskDueState } from './model.ts';
import { reminderInstant } from './reminder.ts';
import { reopenTask } from './lifecycle.ts';
import { completeTask, emptyTaskTrash } from './complete.ts';
import { followingOccurrenceId, importedTaskId } from './occurrence.ts';
import { applyTaskCommand } from './commands.ts';
import { parseTaskInput } from './parse/parse.ts';

const original = 'ab9ed97a-8ab9-4c87-823e-007c533772e6';
const ctx = {
  workspaceId: 'workspace',
  role: 'owner' as const,
  member: (id: string) => id === 'writer',
  accountId: 'writer',
  clientId: null,
  grantId: null,
  automaticId: 'automatic',
};
const commandContext = {
  ...ctx,
  at: '2026-11-30T10:00:00Z',
  fieldRevisions: {},
};
function example() {
  const result = createTask(
    {
      id: 'task',
      occurrenceId: original,
      title: 'Review budget',
      position: 'a',
      due: { date: '2026-11-10', time: '09:00' },
      repeat: {
        pattern: { frequency: 'monthly', on: { ordinal: 2, weekday: 2 } },
        anchor: '2026-11-10',
        interval: 1,
      },
    },
    ctx,
  );
  assert.ok(result.kind === 'created');
  return result.task;
}
await test('advancing an occurrence gives the standard UUID v5 value', () => {
  assert.equal(
    followingOccurrenceId(original, '2026-12-08'),
    'b3aa1394-a5a1-5d0e-8707-75795006f2f3',
  );
});
await test('an imported task has one identity in each workspace', () => {
  const task = '10000000-0000-4000-8000-00000000000A';
  const id = '3f488f79-6598-5e7f-bdbc-e5b5d4aa0b9e';
  assert.equal(importedTaskId(original, task), id);
  assert.equal(importedTaskId(original, task.toLowerCase()), id);
  assert.notEqual(importedTaskId(task, original), id);
  assert.throws(() => importedTaskId(original, 'task'), RangeError);
});
await test('retries of Complete and Reopen cannot undo later work', () => {
  const task = example();
  assert.deepEqual(task.reminders, [{ id: 'automatic', kind: 'automatic' }]);
  const input = {
    occurrenceId: original,
    completionId: 'first',
    accountId: ctx.accountId,
    role: ctx.role,
    at: commandContext.at,
    today: '2026-11-30',
  };
  assert.deepEqual(completeTask(task, { ...input, role: 'viewer' }), {
    kind: 'refused',
    reason: 'permission',
  });
  const first = completeTask(task, input);
  assert.ok(first.kind === 'completed');
  assert.equal(first.task.due?.date, '2026-12-08');
  assert.deepEqual(completeTask(first.task, input), {
    kind: 'unchanged',
  });
  assert.deepEqual(
    reopenTask(first.task, first.completion, 'first', 'viewer'),
    {
      kind: 'refused',
      reason: 'permission',
    },
  );
  const reopened = reopenTask(first.task, first.completion, 'first', ctx.role);
  assert.ok(reopened.kind === 'reopened');
  assert.equal(reopened.task.occurrenceId, original);
  const again = completeTask(reopened.task, {
    ...input,
    completionId: 'second',
  });
  assert.ok(again.kind === 'completed');
  assert.deepEqual(
    reopenTask(again.task, again.completion, 'first', ctx.role),
    {
      kind: 'refused',
      reason: 'later_completion',
    },
  );
});

await test('reopening a one-time task keeps the deadline saved after completion', () => {
  const task = { ...example(), repeat: null };
  const done = completeForReopen(task);
  const due = { date: '2026-12-11', time: '10:00' };
  const edit = applyTaskCommand(
    done.task,
    { kind: 'edit', fields: { due, title: 'Review the new budget' } },
    commandContext,
  );
  assert.ok(edit.kind === 'applied');
  const reopened = reopenTask(
    edit.task,
    done.completion,
    done.completion.id,
    ctx.role,
  );
  assert.ok(reopened.kind === 'reopened');
  assert.deepEqual(reopened.task.due, due);
  assert.equal(reopened.task.title, 'Review the new budget');
  assert.equal(reopened.task.state, 'open');
});

await test('reopening a repeat keeps a later deadline and its occurrence', () => {
  const done = completeForReopen(example());
  const due = { date: '2026-12-11', time: '10:00' };
  const nextOccurrenceId = '82051c56-4918-42f2-b737-62a714544395';
  const edit = applyTaskCommand(
    done.task,
    { kind: 'edit', fields: { due }, nextOccurrenceId },
    commandContext,
  );
  assert.ok(edit.kind === 'applied');
  const reopened = reopenTask(
    edit.task,
    done.completion,
    done.completion.id,
    ctx.role,
  );
  assert.ok(reopened.kind === 'reopened');
  assert.deepEqual(reopened.task.due, due);
  assert.equal(reopened.task.occurrenceId, nextOccurrenceId);
});

await test('reopening a repeat rolls back its deadline and preserves a new reminder and repeat rule', () => {
  const task = example();
  const done = completeForReopen(task);
  assert.ok(task.repeat);
  const repeat = { ...task.repeat, interval: 2 };
  const edited = applyTaskCommand(
    done.task,
    { kind: 'edit', fields: { repeat } },
    commandContext,
  );
  assert.ok(edited.kind === 'applied');
  const reminder = {
    id: 'absolute',
    kind: 'absolute',
    date: '2026-12-07',
    time: '10:00',
    occurrenceId: done.task.occurrenceId,
    spent: false,
  } as const;
  const reminded = applyTaskCommand(
    edited.task,
    { kind: 'addReminder', reminder },
    commandContext,
  );
  assert.ok(reminded.kind === 'applied');
  const reopened = reopenTask(
    reminded.task,
    done.completion,
    done.completion.id,
    ctx.role,
  );
  assert.ok(reopened.kind === 'reopened');
  assert.deepEqual(reopened.task.due, task.due);
  assert.deepEqual(reopened.task.repeat, repeat);
  assert.deepEqual(reopened.task.reminders, [
    ...task.reminders,
    { ...reminder, occurrenceId: task.occurrenceId },
  ]);
});

await test('reopening keeps a deadline edited back to the advanced date after repeat was removed', () => {
  const done = completeForReopen(example());
  const advanced = done.task.due;
  const nextOccurrenceId = '82051c56-4918-42f2-b737-62a714544395';
  const moved = applyTaskCommand(
    { ...done.task, repeat: null },
    {
      kind: 'edit',
      fields: { due: { date: '2026-12-11', time: '09:00' } },
      nextOccurrenceId,
    },
    commandContext,
  );
  assert.ok(moved.kind === 'applied');
  const movedBack = applyTaskCommand(
    moved.task,
    { kind: 'edit', fields: { due: advanced } },
    commandContext,
  );
  assert.ok(movedBack.kind === 'applied');
  const reopened = reopenTask(
    movedBack.task,
    done.completion,
    done.completion.id,
    ctx.role,
  );
  assert.ok(reopened.kind === 'reopened');
  assert.deepEqual(reopened.task.due, advanced);
  assert.equal(reopened.task.occurrenceId, nextOccurrenceId);
});

function completeForReopen(task: ReturnType<typeof example>) {
  const done = completeTask(task, {
    occurrenceId: task.occurrenceId,
    completionId: 'completion',
    accountId: ctx.accountId,
    role: ctx.role,
    at: commandContext.at,
    today: '2026-11-30',
  });
  assert.ok(done.kind === 'completed');
  return done;
}
await test('a stale field edit merges only fields untouched since the seen revision', () => {
  const task = { ...example(), revision: 3 };
  const outcome = applyTaskCommand(
    task,
    {
      kind: 'edit',
      seenRevision: 1,
      fields: { title: 'Old title', priority: 1 },
    },
    { ...commandContext, fieldRevisions: { title: 2 } },
  );
  assert.ok(outcome.kind === 'applied');
  assert.deepEqual(outcome.conflicts, ['title']);
  assert.equal(outcome.task.priority, 1);
  assert.equal(outcome.task.title, task.title);
});
await test('empty Trash requires the observed token after a restore and second removal', () => {
  const one = applyTaskCommand(
    example(),
    { kind: 'trash', trashToken: 'one' },
    commandContext,
  );
  assert.ok(one.kind === 'applied');
  const restored = applyTaskCommand(
    one.task,
    { kind: 'restore' },
    commandContext,
  );
  assert.ok(restored.kind === 'applied');
  const two = applyTaskCommand(
    restored.task,
    { kind: 'trash', trashToken: 'two' },
    commandContext,
  );
  assert.ok(two.kind === 'applied');
  const earlier = { taskId: 'task', trashToken: 'one' };
  const current = { taskId: 'task', trashToken: 'two' };
  assert.deepEqual(
    emptyTaskTrash(ctx.workspaceId, 'owner', [two.task], [earlier]),
    { kind: 'purged', taskIds: [] },
  );
  assert.deepEqual(
    emptyTaskTrash(
      ctx.workspaceId,
      'admin',
      [two.task],
      [earlier, current, current],
    ),
    { kind: 'purged', taskIds: ['task'] },
  );
  assert.deepEqual(emptyTaskTrash('other', 'owner', [two.task], [current]), {
    kind: 'purged',
    taskIds: [],
  });
  assert.deepEqual(
    emptyTaskTrash(ctx.workspaceId, 'editor', [two.task], [current]),
    { kind: 'refused', reason: 'permission' },
  );
  assert.deepEqual(
    applyTaskCommand(
      two.task,
      { kind: 'purge' },
      { ...commandContext, role: 'editor' },
    ),
    { kind: 'refused', reason: 'permission' },
  );
});

await test('an edit that removes the time must preserve the reminder rules', () => {
  const task = example();
  const due = { date: '2026-11-10' };
  const edit = {
    kind: 'edit',
    seenRevision: 1,
    fields: { due },
    nextOccurrenceId: 'ab9ed97a-8ab9-4c87-823e-007c53377211',
  } as const;
  assert.deepEqual(applyTaskCommand(task, edit, commandContext), {
    kind: 'refused',
    reason: 'invalid',
  });
  const removed = applyTaskCommand(
    task,
    { kind: 'removeReminder', id: 'automatic' },
    commandContext,
  );
  assert.ok(removed.kind === 'applied');
  const outcome = applyTaskCommand(removed.task, edit, commandContext);
  assert.ok(outcome.kind === 'applied');
  assert.equal(outcome.task.occurrenceId, edit.nextOccurrenceId);
  assert.deepEqual(outcome.task.due, due);
  assert.deepEqual(
    applyTaskCommand(
      outcome.task,
      {
        kind: 'addReminder',
        reminder: {
          kind: 'absolute',
          id: 'abs',
          date: due.date,
          time: '09:00',
          occurrenceId: original,
          spent: false,
        },
      },
      commandContext,
    ),
    { kind: 'refused', reason: 'invalid' },
  );
});

await test('a date and time on an Inbox task keeps the occurrence and adds the automatic reminder', () => {
  const created = createTask(
    { id: 'one', occurrenceId: original, title: 'Call', position: 'a' },
    ctx,
  );
  assert.ok(created.kind === 'created');
  assert.equal(created.task.assigneeId, ctx.accountId);
  const due = { date: '2026-12-01', time: '15:00' };
  const outcome = applyTaskCommand(
    created.task,
    { kind: 'edit', seenRevision: 1, fields: { due } },
    commandContext,
  );
  assert.ok(outcome.kind === 'applied');
  assert.deepEqual(outcome.task.reminders, [
    { id: ctx.automaticId, kind: 'automatic' },
  ]);
  assert.equal(outcome.task.occurrenceId, created.task.occurrenceId);
});

await test('yesterday gives an overdue task across a month boundary', () => {
  const instant = Date.parse('2026-12-01T10:00Z');
  const parsed = parseTaskInput('Review budget yesterday', {
    instant,
    timeZone: 'UTC',
    dateOrder: 'dmy',
    members: [],
  });
  const deadline = parsed.parts[0];
  assert.ok(deadline?.kind === 'date');
  assert.equal(deadline.value, '2026-11-30');
  assert.equal(
    taskDueState(
      { ...example(), due: { date: deadline.value } },
      instant,
      'UTC',
    ),
    'overdue',
  );
});

await test('a timed deadline is past through the second pass of a repeated hour', () => {
  const task = { ...example(), due: { date: '2026-11-01', time: '01:30' } };
  assert.equal(
    taskDueState(task, Date.parse('2026-11-01T06:10Z'), 'America/New_York'),
    'overdue',
  );
  assert.equal(
    taskDueState(task, Date.parse('2026-11-01T05:10Z'), 'America/New_York'),
    'today',
  );
});

await test('a relative reminder subtracts elapsed minutes across the clock change', () => {
  const task = { ...example(), due: { date: '2026-03-08', time: '03:15' } };
  const reminder = { id: 'rel', kind: 'relative', minutes: 60 } as const;
  assert.equal(
    reminderInstant(task, reminder, 'America/New_York', null),
    Date.parse('2026-03-08T06:15Z'),
  );
  assert.equal(
    reminderInstant(task, { kind: 'automatic', id: 'auto' }, 'UTC', null),
    null,
  );
  assert.equal(reminderInstant(task, reminder, null, 0), null);
  const absolute = {
    id: 'abs',
    kind: 'absolute',
    date: '2026-03-07',
    time: '17:00',
    spent: false,
    occurrenceId: original,
  } as const;
  assert.equal(
    reminderInstant(task, absolute, 'UTC', null),
    Date.parse('2026-03-07T17:00Z'),
  );
  assert.equal(
    reminderInstant(task, { ...absolute, spent: true }, 'UTC', null),
    null,
  );
  assert.equal(
    reminderInstant(task, { ...absolute, occurrenceId: 'other' }, 'UTC', null),
    null,
  );
});

await test('a new task with a reminder at the automatic offset gets no automatic reminder', () => {
  const at = { kind: 'relative' as const, id: 'at-due', minutes: 10 };
  const create = (minutes: number) =>
    createTask(
      {
        id: 'task',
        occurrenceId: original,
        title: 'Watch test',
        position: 'a',
        due: { date: '2026-12-10', time: '13:40' },
        reminders: [{ ...at, minutes }],
      },
      { ...ctx, automaticMinutes: 10 },
    );
  const same = create(10);
  assert.ok(same.kind === 'created');
  assert.deepEqual(same.task.reminders, [at]);
  const other = create(0);
  assert.ok(other.kind === 'created');
  assert.deepEqual(other.task.reminders, [
    { ...at, minutes: 0 },
    { id: ctx.automaticId, kind: 'automatic' },
  ]);
});
