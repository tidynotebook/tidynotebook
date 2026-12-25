import assert from 'node:assert/strict';
import test from 'node:test';
import { editedAfterCompletion } from './completion-events.ts';
import { reopenTask } from './lifecycle.ts';
import type { Task, TaskCompletion } from './model.ts';
import { followingOccurrenceId } from './occurrence.ts';
import {
  mergeReturnedTask,
  type HeldTask,
  type ReturnedTask,
} from './return.ts';

const id = (digit: string) => `${digit.repeat(8)}-0000-4000-8000-000000000000`;
const task = id('1');
const space = id('2');
const me = id('3');
const mia = id('4');
const gone = id('5');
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
  return {
    ...state,
    revision: 6,
    completions: [],
    reopened: [],
    knownFor: 0,
    ...change,
  };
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

/** The to-do of the server, with the fields that changed after the restore. */
const server = (
  value: Task,
  later: readonly string[] = [],
  completions: readonly TaskCompletion[] = [],
): HeldTask => ({
  task: value,
  completions,
  changes: Object.fromEntries(
    later.map((field) => [field, { isLater: true, knownRevision: null }]),
  ),
  isForked: later.length > 0,
  knownRevision: 0,
  returnedCompletions: new Set(),
});

/** The to-do of the server after a device that knew `revision` gave it back. */
const givenBack = (
  value: Task,
  revision: number,
  completions: readonly TaskCompletion[] = [],
): HeldTask => ({
  task: value,
  completions,
  changes: Object.fromEntries(
    Object.keys(value).map((field) => [
      field,
      { isLater: true, knownRevision: revision },
    ]),
  ),
  isForked: true,
  knownRevision: revision,
  returnedCompletions: new Set(completions.map(({ id: row }) => row)),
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
    ownApp: (client) => client === 'app',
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
  assert.ok(!merged.changed.includes('title'));
  assert.equal(merged.task.revision, 10);
});

await test('the answer names the texts that a later text replaced', () => {
  const mine = returned({ title: 'Mine', description: '- [x] a', priority: 1 });
  const conflictsOf = (before: HeldTask, item = mine) =>
    merge(item, before).conflicts;
  const newer = held({ title: 'Theirs', description: '- [ ] a', priority: 2 });
  const fields = ['title', 'description', 'priority'];
  // A check is no text, and a priority has no words.
  assert.deepEqual(conflictsOf(server(newer, fields)), ['title']);
  // The device sends an older text than the device that came before it.
  assert.deepEqual(conflictsOf(givenBack({ ...newer, revision: 9 }, 9)), []);
  // The server did not lose the text of the device.
  const read = {
    ...server({ ...newer, revision: 9 }, fields),
    isForked: false,
  };
  assert.deepEqual(conflictsOf(read), []);
  assert.deepEqual(conflictsOf(server(held())), []);
});

await test('the revision is at least the one that the device knows', () => {
  const merged = merge(returned({ title: 'Lost' }), server(held()));
  assert.equal(merged.task.revision, 6);
});

await test('one revision never names two states', () => {
  // The server keeps a later title, so the to-do is not the one of the device.
  const merged = merge(
    returned({ title: 'Lost', description: 'Lost words' }),
    server(held({ title: 'Later' }), ['title']),
  );
  assert.equal(merged.task.title, 'Later');
  assert.equal(merged.task.revision, 7);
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
        revision: 3,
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
  assert.deepEqual([merged.added, merged.removed], [[], []]);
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

await test('an undo after a return puts the checks of the steps back', () => {
  const done = completion('b', first, { checkedSteps: [0] });
  const { task: back, added } = merge(
    returned({
      description: '- [ ] Fill the can\n- [ ] Water',
      repeat: weekly,
      due: { date: '2026-12-08' },
      occurrenceId: second,
      completions: [done],
    }),
    server(held({ description: '- [x] Fill the can', repeat: weekly })),
  );
  assert.deepEqual(added, [done]);
  const undone = reopenTask(back, added[0] ?? null, done.id, 'editor');
  assert.ok(undone.kind === 'reopened');
  assert.equal(undone.task.description, '- [x] Fill the can\n- [ ] Water');
  assert.equal(undone.task.occurrenceId, first);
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
  assert.deepEqual(merged.task.due, { date: '2026-12-08' });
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
  assert.deepEqual(merged.removed, [row]);
});

await test('a completed to-do keeps the completion of its date', () => {
  const done = completion('b', first);
  const state = held({ state: 'completed', revision: 5 });
  const merged = merge(
    returned({ title: 'Water the garden' }, state),
    givenBack(state, 5, [done]),
  );
  assert.equal(merged.task.title, 'Water the garden');
  assert.equal(merged.task.state, 'completed');
  assert.deepEqual(merged.removed, []);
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
  assert.equal(kept.task.assigneeId, null);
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

await test('a revision that is too high is refused', () => {
  const kindOf = (revision: number) =>
    mergeReturnedTask(returned({ revision }), null, {
      workspaceId: space,
      accountId: me,
      member: () => true,
      ownApp: () => false,
      keyIsFree: true,
      now,
    }).kind;
  assert.equal(kindOf(1_000_000_000), 'merged');
  assert.equal(kindOf(1_000_000_001), 'refused');
});

await test('a to-do that is not valid is refused', () => {
  assert.deepEqual(
    mergeReturnedTask(returned({ title: ' ' }), null, {
      workspaceId: space,
      accountId: me,
      member: () => true,
      ownApp: () => true,
      keyIsFree: true,
      now,
    }),
    { kind: 'refused' },
  );
});

await test('a date with no time ends the newer reminders of the server', () => {
  const merged = merge(
    returned({ due: { date: '2026-12-02' } }),
    server(
      held({
        due: { date: '2026-12-01', time: '10:00' },
        reminders: [{ id: id('e'), kind: 'relative', minutes: 30 }],
      }),
      ['reminders'],
    ),
  );
  assert.deepEqual(merged.task.due, { date: '2026-12-02' });
  assert.deepEqual(merged.task.reminders, []);
  assert.ok(merged.isRecorded);
});

await test('the newest device wins, also with the values of the backup', () => {
  const backup = held({ revision: 1 });
  const newest = returned({ revision: 3 });
  const older = returned({ revision: 2, title: 'Older name' });
  const first = merge(newest, server(backup));
  assert.equal(first.task.revision, 3);
  assert.ok(first.changed.includes('title'));
  const last = merge(older, givenBack(first.task, 3));
  assert.deepEqual(
    [last.task.title, last.task.revision, last.changed],
    [backup.title, 3, []],
  );
  const other = merge(older, server(backup));
  assert.equal(other.task.title, 'Older name');
  assert.equal(
    merge(newest, givenBack(other.task, 2)).task.title,
    backup.title,
  );
});

await test('a device that lost nothing changes nothing', () => {
  const merged = merge(
    returned({
      revision: 3,
      title: 'Before the edit of another person',
      completions: [completion('b', second)],
    }),
    {
      ...server(held({ revision: 5 })),
      changes: { title: { isLater: true, knownRevision: null } },
    },
  );
  assert.deepEqual(merged.changed, []);
  assert.deepEqual([merged.added, merged.removed], [[], []]);
  assert.equal(merged.task.revision, 5);
});

await test('a date that is open on the server gets no completion', () => {
  const rows = ['2026-12-01', '2026-12-08', '2026-12-15'].map((date, index) =>
    completion(String(index + 6), id(String(index + 6)), { due: { date } }),
  );
  const merged = merge(
    returned({
      repeat: weekly,
      due: { date: '2026-12-22' },
      occurrenceId: id('d'),
      completions: rows,
    }),
    server(
      held({
        repeat: weekly,
        due: { date: '2026-12-15' },
        occurrenceId: id('c'),
      }),
      ['due'],
    ),
  );
  assert.deepEqual(merged.task.due, { date: '2026-12-15' });
  assert.deepEqual(merged.added, rows.slice(0, 2));
});

await test('one date gets one completion, also with another occurrence', () => {
  const due = { date: '2026-12-08' };
  const row = completion('b', second, { due });
  const merged = merge(
    returned({ completions: [completion('c', id('e'), { due })] }),
    server(
      held({
        repeat: weekly,
        due: { date: '2026-12-22' },
        occurrenceId: third,
      }),
      ['due'],
      [row],
    ),
  );
  assert.deepEqual([merged.added, merged.removed], [[], []]);
});

await test('completions that were taken back before the loss go away', () => {
  const rows = ['6', '7', '8'].map((digit, index) =>
    completion(digit, id(digit), {
      due: { date: `2026-12-0${index + 1}` },
      completedAt: `2026-12-0${index + 1}T08:00:00.000Z`,
    }),
  );
  const [first, ...reopened] = rows;
  const state = {
    repeat: weekly,
    due: { date: '2026-12-02' },
    occurrenceId: id('7'),
    reopened: reopened.map((row) => row.id),
  };
  const later = held({
    repeat: weekly,
    due: { date: '2026-12-29' },
    occurrenceId: id('d'),
  });
  assert.deepEqual(
    merge(returned(state), server(later, [], rows)).removed,
    reopened,
  );
  // An earlier device brought these rows, and this one does not have them.
  const newer = returned({
    ...state,
    completions: rows.slice(0, 1),
    reopened: [],
  });
  assert.deepEqual(merge(newer, givenBack(later, 4, rows)).removed, reopened);
  assert.deepEqual(merge(newer, givenBack(later, 8, rows)).removed, []);
  // Somebody completed the last date after the device read the to-do.
  const day = 86_400_000;
  const knownFor = now.getTime() - Date.parse('2026-12-02T12:00:00.000Z');
  assert.ok(first && knownFor > day);
  assert.deepEqual(
    merge(returned({ ...state, knownFor }), server(later, [], rows)).removed,
    reopened.slice(0, 1),
  );
});

await test('only the own app of the sender keeps its source', () => {
  const source = { url: null, key: 'k', clientId: 'other' };
  const alone = merge(returned({ source }), null);
  assert.equal(alone.task.source, null);
  // A later sender who uses the app can still give the source back.
  assert.ok(!alone.changed.includes('source'));
  const { source: _unknown, ...changes } = givenBack(alone.task, 6).changes;
  const later = merge(
    returned({ source }),
    { ...givenBack(alone.task, 6), changes },
    { ownApp: () => true },
  );
  assert.deepEqual(later.task.source, source);
  assert.deepEqual(
    merge(returned({ source }), server(held({ source }))).task.source,
    source,
  );
  assert.equal(
    merge(returned({ source: { ...source, clientId: null } }), null).task
      .source,
    null,
  );
});

await test('a to-do that the server does not have and that is too old expires', () => {
  const day = 86_400_000;
  const ctx = {
    workspaceId: space,
    accountId: me,
    member: () => true,
    ownApp: () => true,
    keyIsFree: true,
    now,
  };
  const old = returned({ knownFor: 91 * day });
  assert.deepEqual(mergeReturnedTask(old, null, ctx), { kind: 'expired' });
  assert.equal(mergeReturnedTask(old, server(held()), ctx).kind, 'merged');
  assert.equal(
    mergeReturnedTask({ ...old, knownFor: 89 * day }, null, ctx).kind,
    'merged',
  );
});

await test('the server records a device that knew more, also when nothing changes', () => {
  const later = [
    ...['title', 'description', 'priority', 'state', 'occurrenceId', 'due'],
    ...['repeat', 'source', 'assigneeId', 'reminders', 'trashedAt'],
  ];
  const before = server(held(), later);
  const ctx = {
    workspaceId: space,
    accountId: me,
    member: () => true,
    ownApp: () => false,
    keyIsFree: true,
    now,
  };
  const merge = mergeReturnedTask(returned(), before, ctx);
  assert.ok(merge.kind === 'merged');
  assert.deepEqual([merge.changed, merge.isRecorded], [[], true]);
  assert.equal(merge.task.revision, 6);
  const again = mergeReturnedTask(
    returned(),
    { ...before, task: merge.task, knownRevision: 6 },
    ctx,
  );
  assert.ok(again.kind === 'merged' && !again.isRecorded);
});

const plants = '- [ ] Fill the can\n- [ ] Water';
const checked = '- [x] Fill the can\n- [ ] Water';
const done = held({
  repeat: weekly,
  description: plants,
  due: { date: '2026-12-08' },
  occurrenceId: second,
});
const undo = (value: Task, row: TaskCompletion, edits: readonly string[]) =>
  reopenTask(
    value,
    row,
    row.id,
    'owner',
    editedAfterCompletion(
      [
        { command: 'return', edited: edits, added: [], kept: [], removed: [] },
        { command: 'complete', edited: [], added: [], kept: [], removed: [] },
      ],
      row.id,
    ),
  );

await test('an undo after a title came back puts the date and the checks back', () => {
  const row = completion('c', first, { checkedSteps: [0] });
  const title = returned(
    { title: 'Water all plants', completions: [row] },
    done,
  );
  const merged = merge(title, server(done, [], [row]));
  assert.equal(merged.task.title, 'Water all plants');
  assert.ok(merged.changed.includes('due'));
  assert.deepEqual(merged.edited, []);
  const open = undo(merged.task, row, merged.edited);
  assert.ok(open.kind === 'reopened');
  assert.deepEqual(open.task.due, { date: '2026-12-01' });
  assert.equal(open.task.description, checked);
  const later = merge(title, givenBack(done, 5, [row]));
  assert.deepEqual(later.edited, []);
});

await test('a return names the date and the text that a person edited', () => {
  const row = completion('c', first, { checkedSteps: [0] });
  const names = (change: Partial<ReturnedTask>, rows = [row]) =>
    merge(
      returned({ completions: [row], ...change }, done),
      server(done, [], rows),
    ).edited;
  assert.deepEqual(names({ due: { date: '2026-12-30' } }), ['due']);
  assert.deepEqual(names({ description: checked }), ['description']);
  assert.deepEqual(names({ description: 'Water' }), ['description']);
  // A completion that comes with the return moved the date and the checks.
  const before = held({ repeat: weekly, description: checked });
  const moved = merge(returned({ completions: [row] }, done), server(before));
  assert.deepEqual(moved.added.length, 1);
  assert.deepEqual(moved.edited, []);
  const back = merge(
    returned({ reopened: [row.id], knownFor: 1 }, before),
    server(done, [], [row]),
  );
  assert.deepEqual(back.removed, [row]);
  assert.deepEqual(back.edited, []);
});

await test('the newest completion of a completed to-do wins in each order', () => {
  const old = completion('c', first, {
    completedAt: '2026-12-02T08:00:00.000Z',
  });
  const last = completion('d', first, {
    completedAt: '2026-12-03T08:00:00.000Z',
  });
  const completed = held({ state: 'completed' });
  const early = returned({ revision: 4, completions: [old] }, completed);
  const late = returned(
    { revision: 6, completions: [last], reopened: [old.id] },
    completed,
  );
  const one = merge(early, server(held()));
  const two = merge(late, givenBack(one.task, 4, one.added));
  assert.deepEqual(two.removed, one.added);
  assert.deepEqual(
    two.added.map(({ id: row, completedAt }) => [row, completedAt]),
    [[last.id, last.completedAt]],
  );
  const first2 = merge(late, server(held()));
  const again = merge(early, givenBack(first2.task, 6, first2.added));
  assert.deepEqual([again.added, again.removed], [[], []]);
  // The backup can have the older completion too.
  const kept = merge(late, server(completed, [], [old]));
  assert.deepEqual(kept.removed, [old]);
  assert.equal(kept.added[0]?.id, last.id);
});

await test('a completion gets the checks that an older app did not send', () => {
  const bare = completion('c', first);
  const row = { ...bare, checkedSteps: [0] };
  const item = returned({ revision: 5, completions: [row] }, done);
  const merged = merge(item, givenBack(done, 6, [bare]));
  assert.deepEqual(merged.filled, [row]);
  assert.deepEqual(merge(item, givenBack(done, 6, [row])).filled, []);
  assert.deepEqual(merge(item, server(done, [], [bare])).filled, []);
  const byMia = givenBack(done, 6, [{ ...bare, completedBy: mia }]);
  assert.deepEqual(merge(item, byMia).filled, []);
});

await test('a completion that the device has stays, also when it is named as taken back', () => {
  const row = completion('c', first, { completedBy: mia });
  const merged = merge(
    returned({ completions: [row], reopened: [row.id] }, done),
    server(done, [], [row]),
  );
  assert.deepEqual([merged.added, merged.removed], [[], []]);
});
