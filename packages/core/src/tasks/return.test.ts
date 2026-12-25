import assert from 'node:assert/strict';
import test from 'node:test';
import type { Task, TaskCompletion } from './model.ts';
import { followingOccurrenceId } from './occurrence.ts';
import {
  mergeReturnedTask,
  type HeldTask,
  type ReturnedTask,
} from './return.ts';

const id = (digit: string) => `${digit.repeat(8)}-0000-4000-8000-000000000000`;
const [task, space, me, mia, gone] = ['1', '2', '3', '4', '5'].map(id) as [
  string,
  string,
  string,
  string,
  string,
];
const first = id('a');
const second = followingOccurrenceId(first, '2026-12-08');
const third = followingOccurrenceId(second, '2026-12-15');
const now = new Date('2026-12-25T12:00:00.000Z');

const weekly: Task['repeat'] = {
  pattern: { frequency: 'weekly', weekdays: [2] },
  anchor: '2026-12-01',
  interval: 1,
};

const held = (change: Partial<Task> = {}): Task => ({
  id: task,
  workspaceId: space,
  title: 'Water the plants',
  description: '',
  due: { date: '2026-12-01' },
  priority: 4,
  assigneeId: me,
  repeat: null,
  occurrenceId: first,
  position: 'a',
  revision: 3,
  state: 'open',
  source: null,
  reminders: [],
  createdBy: me,
  createdByGrant: null,
  trashedAt: null,
  trashToken: null,
  ...change,
});

function returned(
  change: Partial<ReturnedTask> = {},
  from: Task = held(),
): ReturnedTask {
  const {
    workspaceId: _space,
    createdBy: _creator,
    createdByGrant: _grant,
    trashedAt: _trashed,
    trashToken: _token,
    ...state
  } = from;
  return { ...state, revision: 6, completions: [], knownFor: 0, ...change };
}

const completion = (
  digit: string,
  occurrenceId: string,
  change: Partial<TaskCompletion> = {},
): TaskCompletion => ({
  id: id(digit),
  workspaceId: space,
  taskId: task,
  occurrenceId,
  due: { date: '2026-12-01' },
  completedAt: '2026-12-01T08:00:00.000Z',
  completedBy: me,
  ...change,
});

const server = (
  value: Task,
  later: readonly string[] = [],
  completions: readonly TaskCompletion[] = [],
): HeldTask => ({
  task: value,
  completions,
  changedSince: (fields) => fields.some((field) => later.includes(field)),
});

function merge(
  item: ReturnedTask,
  before: HeldTask | null,
  change: Partial<Parameters<typeof mergeReturnedTask>[2]> = {},
) {
  const merged = mergeReturnedTask(item, before, {
    workspaceId: space,
    accountId: me,
    member: (account) => account === me || account === mia,
    keyIsFree: true,
    now,
    ...change,
  });
  assert.ok(merged.kind === 'merged');
  return merged;
}

await test('the lost state comes back, and a later change of the server stays', () => {
  const merged = merge(
    returned({ title: 'Lost title', description: 'Lost words', priority: 1 }),
    server(held({ title: 'Later title', revision: 9 }), ['title']),
  );
  assert.equal(merged.task.title, 'Later title');
  assert.equal(merged.task.description, 'Lost words');
  assert.equal(merged.task.priority, 1);
  assert.deepEqual(merged.changed, ['description', 'priority']);
  assert.equal(merged.task.revision, 10);
});

await test('the revision is at least the one that the device knows', () => {
  const merged = merge(returned({ title: 'Lost' }), server(held()));
  assert.equal(merged.task.revision, 6);
});

await test('an equal state changes nothing, whatever the order of its names', () => {
  const due = { date: '2026-12-01', time: '08:00' };
  const before = held({
    due,
    reminders: [
      { id: id('7'), kind: 'automatic' },
      { id: id('8'), kind: 'relative', minutes: 10 },
    ],
  });
  const merged = merge(
    returned(
      {
        due: { time: '08:00', date: '2026-12-01' },
        reminders: [
          { kind: 'relative', minutes: 10, id: id('8') },
          { kind: 'automatic', id: id('7') },
        ],
      },
      before,
    ),
    server(before),
  );
  assert.deepEqual(merged.changed, []);
  assert.equal(merged.task.revision, 3);
  assert.deepEqual([merged.added, merged.removed], [[], null]);
});

await test('a completed repeating to-do keeps its next date and its rows', () => {
  const rows = [completion('b', first), completion('c', second)];
  const merged = merge(
    returned({
      repeat: weekly,
      due: { date: '2026-12-15' },
      occurrenceId: third,
      completions: rows,
    }),
    server(held({ repeat: weekly })),
  );
  assert.deepEqual(merged.task.due, { date: '2026-12-15' });
  assert.equal(merged.task.occurrenceId, third);
  assert.deepEqual(merged.added, rows);
});

await test('a date that somebody completed on the server again comes one time', () => {
  const again = completion('d', first, { completedBy: mia });
  const merged = merge(
    returned({
      repeat: weekly,
      due: { date: '2026-12-15' },
      occurrenceId: third,
      completions: [completion('b', first), completion('c', second)],
    }),
    server(
      held({
        repeat: weekly,
        due: { date: '2026-12-08' },
        occurrenceId: second,
      }),
      ['state', 'occurrenceId', 'due'],
      [again],
    ),
  );
  assert.equal(merged.task.occurrenceId, second);
  assert.deepEqual(merged.changed, []);
  // The second date is open on the server, so it has no completion.
  assert.deepEqual(merged.added, []);
});

await test('a to-do that the person opened again loses its completion', () => {
  const row = completion('b', first);
  const merged = merge(
    returned({ state: 'open' }),
    server(held({ state: 'completed' }), [], [row]),
  );
  assert.equal(merged.task.state, 'open');
  assert.deepEqual(merged.removed, row);
});

await test('a completed to-do with no completion stays open', () => {
  const merged = merge(returned({ state: 'completed' }), null);
  assert.equal(merged.task.state, 'open');
});

await test('the sender is the creator and the completer, a member the assignee', () => {
  const merged = merge(
    returned({
      state: 'completed',
      assigneeId: gone,
      completions: [
        completion('b', first, { completedAt: '2027-01-01T00:00:00.000Z' }),
      ],
    }),
    null,
  );
  assert.equal(merged.task.createdBy, me);
  assert.equal(merged.task.assigneeId, null);
  assert.equal(merged.added[0]?.completedBy, me);
  assert.equal(merged.added[0].completedAt, now.toISOString());

  const kept = merge(returned({ assigneeId: gone }), server(held()));
  assert.equal(kept.task.assigneeId, me);
  const other = merge(
    returned({ assigneeId: mia }),
    server(held({ createdBy: mia })),
  );
  assert.deepEqual([other.task.createdBy, other.task.assigneeId], [mia, mia]);
});

await test('a sent reminder stays sent, and one without a time goes', () => {
  const absolute = {
    id: id('7'),
    kind: 'absolute',
    date: '2026-12-01',
    time: '08:00',
    occurrenceId: first,
    spent: false,
  } as const;
  const sent = { ...absolute, spent: true };
  for (const [device, before, later] of [
    [absolute, sent, []],
    [sent, absolute, ['reminders']],
  ] as const) {
    const merged = merge(
      returned({ reminders: [device, { id: id('8'), kind: 'automatic' }] }),
      server(held({ reminders: [before] }), later),
    );
    assert.deepEqual(merged.task.reminders, [sent]);
  }
});

await test('a source key that another to-do has now is left out', () => {
  const source = { url: 'https://example.test/1', key: 'k', clientId: 'app' };
  assert.deepEqual(
    merge(returned({ source }), null, { keyIsFree: false }).task.source,
    { url: 'https://example.test/1', key: null, clientId: null },
  );
  assert.deepEqual(merge(returned({ source }), null).task.source, source);
});

await test('a to-do comes out of Trash only without a later deletion', () => {
  const inTrash = held({
    trashedAt: '2026-12-02T00:00:00.000Z',
    trashToken: id('9'),
  });
  assert.equal(merge(returned(), server(inTrash)).task.trashedAt, null);
  assert.equal(
    merge(returned(), server(inTrash, ['trashedAt'])).task.trashedAt,
    inTrash.trashedAt,
  );
});

await test('a to-do that is not valid is refused', () => {
  assert.deepEqual(
    mergeReturnedTask(returned({ title: ' ' }), null, {
      workspaceId: space,
      accountId: me,
      member: () => true,
      keyIsFree: true,
      now,
    }),
    { kind: 'refused' },
  );
});
