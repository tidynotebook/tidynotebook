/**
 * Checks that the order in which devices give a to-do back changes nothing.
 *
 * The test keeps a to-do and its events in memory, as the server stores them.
 */
import assert from 'node:assert/strict';
import test from 'node:test';
import { applyTaskCommand, type TaskCommand } from './commands.ts';
import { completeTask } from './complete.ts';
import { reopenTask } from './lifecycle.ts';
import type { Task, TaskCompletion } from './model.ts';
import {
  mergeReturnedTask,
  type HeldTask,
  type ReturnedTask,
} from './return.ts';

const rounds = 3000;
const hour = 3_600_000;
const start = Date.UTC(2026, 11, 1);
const me = '30000000-0000-4000-8000-000000000000';
const mia = '40000000-0000-4000-8000-000000000000';
const space = '20000000-0000-4000-8000-000000000000';
const orders = [
  [0, 1, 2],
  [0, 2, 1],
  [1, 0, 2],
  [1, 2, 0],
  [2, 0, 1],
  [2, 1, 0],
];
/** The fields that change together. */
const groups = [
  ['title'],
  ['description'],
  ['priority'],
  ['assigneeId'],
  ['reminders'],
  ['state', 'occurrenceId', 'due', 'repeat'],
];

type Event = {
  readonly revision: number;
  readonly at: number;
  readonly changed: readonly string[];
  readonly knownRevision: number | null;
  readonly returned: readonly string[];
};

type Server = {
  readonly task: Task;
  readonly completions: readonly TaskCompletion[];
  readonly events: readonly Event[];
};

function randomOf(seed: number) {
  let state = Math.imul(seed, 1_597_334_677);
  const next = (): number => {
    state = (state + 0x6d2b79f5) | 0;
    let mix = Math.imul(state ^ (state >>> 15), 1 | state);
    mix = (mix + Math.imul(mix ^ (mix >>> 7), 61 | mix)) ^ mix;
    return ((mix ^ (mix >>> 14)) >>> 0) / 4_294_967_296;
  };
  const below = (end: number) => Math.floor(next() * end);
  const pick = <T>(values: readonly [T, ...T[]]): T =>
    values[below(values.length)] ?? values[0];
  const id = () => {
    const digits = (length: number) =>
      Array.from({ length }, () => below(16).toString(16)).join('');
    return `${digits(8)}-0000-4000-8000-${digits(12)}`;
  };
  return { below, pick, id };
}

type Random = ReturnType<typeof randomOf>;

const dayOf = (days: number) =>
  new Date(start + days * 24 * hour).toISOString().slice(0, 10);

/** The change that a person makes at one time. */
function changed(
  { task, completions, events }: Server,
  kind: string,
  at: number,
  { below, pick, id }: Random,
): Server {
  const time = new Date(at).toISOString();
  const store = (
    next: Task,
    fields: readonly string[],
    rows = completions,
  ): Server => ({
    task: next,
    completions: rows,
    events: [
      ...events,
      {
        revision: next.revision,
        at,
        changed: fields,
        knownRevision: null,
        returned: [],
      },
    ],
  });
  const role = 'owner' as const;
  const latest = completions.toSorted((a, b) =>
    a.completedAt < b.completedAt ? 1 : -1,
  )[0];
  if (kind === 'complete') {
    const done = completeTask(task, {
      occurrenceId: task.occurrenceId,
      completionId: id(),
      accountId: me,
      role,
      at: time,
      today: dayOf(below(6)),
    });
    return done.kind === 'completed' &&
      completions.every(
        ({ occurrenceId }) => occurrenceId !== task.occurrenceId,
      )
      ? store(
          done.task,
          ['state', 'occurrenceId', 'due'],
          [...completions, done.completion],
        )
      : { task, completions, events };
  }
  if (kind === 'reopen' && latest) {
    const open = reopenTask(task, latest, latest.id, role);
    return open.kind === 'reopened'
      ? store(
          open.task,
          ['state', 'occurrenceId', 'due'],
          completions.filter((row) => row !== latest),
        )
      : { task, completions, events };
  }
  const date = dayOf(below(8));
  const due = below(3) === 0 ? { date } : { date, time: '10:00' };
  const reminder = task.reminders[0];
  const commands: [TaskCommand, ...TaskCommand[]] = [
    { kind: 'edit', fields: { title: pick(['One', 'Two', 'Three']) } },
    { kind: 'edit', fields: { description: pick(['', 'a', 'b']) } },
    { kind: 'edit', fields: { priority: pick([1, 4]) } },
    { kind: 'edit', fields: { assigneeId: pick([me, mia, null]) } },
    {
      kind: 'addReminder',
      reminder: { id: id(), kind: 'relative', minutes: below(60) },
    },
  ];
  if (reminder) commands.push({ kind: 'removeReminder', id: reminder.id });
  const outcome = applyTaskCommand(
    task,
    kind === 'due' ? { kind: 'edit', fields: { due } } : pick(commands),
    {
      role,
      member: () => true,
      automaticId: null,
      at: time,
      fieldRevisions: {},
    },
  );
  return outcome.kind === 'applied'
    ? store(outcome.task, outcome.changed)
    : { task, completions, events };
}

/** What the server knows about a to-do when a device gives it back. */
function heldBy(
  { task, completions, events }: Server,
  returned: ReturnedTask,
  now: number,
): HeldTask {
  const knownAt = now - returned.knownFor;
  return {
    task,
    completions,
    changes: Object.fromEntries(
      events.flatMap(({ changed: fields, at, knownRevision }) =>
        fields.map((field) => [
          field,
          { isLater: at > knownAt, knownRevision },
        ]),
      ),
    ),
    isForked: events.some(
      ({ revision, at }) => revision <= returned.revision && at > knownAt,
    ),
    knownRevision: Math.max(
      0,
      ...events.map(({ knownRevision }) => knownRevision ?? 0),
    ),
    returnedCompletions: new Set(events.flatMap((event) => event.returned)),
  };
}

function givenBack(
  server: Server | null,
  returned: ReturnedTask,
  now: number,
  member: (account: string) => boolean,
): { readonly server: Server; readonly isRecorded: boolean } {
  const merge = mergeReturnedTask(
    returned,
    server && heldBy(server, returned, now),
    {
      workspaceId: space,
      accountId: me,
      member,
      ownApp: () => false,
      keyIsFree: true,
      now: new Date(now),
    },
  );
  assert.ok(merge.kind === 'merged');
  const { task, added, removed, isRecorded } = merge;
  const completions = [
    ...(server?.completions.filter((row) => !removed.includes(row)) ?? []),
    ...added,
  ];
  const occurrences = new Set(completions.map((row) => row.occurrenceId));
  assert.equal(occurrences.size, completions.length);
  const event: Event = {
    revision: task.revision,
    at: now,
    changed: merge.changed,
    knownRevision: returned.revision,
    returned: added.map(({ id }) => id),
  };
  return {
    server: {
      task,
      completions,
      events: isRecorded
        ? [...(server?.events ?? []), event]
        : (server?.events ?? []),
    },
    isRecorded,
  };
}

/** What a device with this state sends after it read the server. */
function sentBy(
  { task, completions }: Server,
  served: Server | null,
  knownFor: number,
): ReturnedTask {
  const {
    workspaceId: _space,
    createdBy: _creator,
    createdByGrant: _grant,
    trashedAt: _trashed,
    trashToken: _token,
    ...fields
  } = task;
  return {
    ...fields,
    knownFor,
    completions,
    reopened: (served?.completions ?? []).flatMap(({ id }) =>
      completions.some((row) => row.id === id) ? [] : [id],
    ),
  };
}

const valuesOf = (task: Task, fields: readonly string[]) => {
  const reminders = task.reminders.toSorted((a, b) => (a.id < b.id ? -1 : 1));
  const values = new Map<string, unknown>(
    Object.entries({ ...task, reminders }),
  );
  return Object.fromEntries(fields.map((field) => [field, values.get(field)]));
};

const datesOf = ({ completions }: Server) =>
  completions.flatMap(({ due }) => (due ? [due.date] : [])).toSorted();

/** The device or the server with the newest state of a group of fields. */
function newestOf(
  fields: readonly string[],
  newest: Server,
  served: Server | null,
  { task: { revision: lastSaved } }: Server,
): Server {
  const isLater = served?.events.some(
    ({ revision, changed: names }) =>
      revision > lastSaved && fields.some((field) => names.includes(field)),
  );
  const isLost = newest.task.revision > lastSaved;
  return served && (isLater || !isLost) ? served : newest;
}

await test('three devices give one result in each order', () => {
  let passed = 0;
  for (let seed = 1; seed <= rounds; seed += 1) {
    const random = randomOf(seed);
    const { below, pick, id } = random;
    let kind = 'edit';
    const nextKind = () =>
      below(5) < 2
        ? pick(['edit', 'due', 'complete', 'complete', 'reopen'])
        : kind;
    const date = dayOf(below(5));
    const first: Task = {
      id: id(),
      workspaceId: space,
      title: 'One',
      description: '',
      due: { date, time: '10:00' },
      priority: 4,
      assigneeId: me,
      repeat:
        below(4) === 0
          ? null
          : { pattern: { frequency: 'daily' }, anchor: date, interval: 1 },
      occurrenceId: id(),
      position: 'a',
      revision: 1,
      state: 'open',
      source: null,
      reminders: [],
      createdBy: me,
      createdByGrant: null,
      trashedAt: null,
      trashToken: null,
    };
    const fields = [...groups.flat(), 'source'];
    let state: Server = {
      task: first,
      completions: [],
      events: [
        {
          revision: 1,
          at: start,
          changed: fields,
          knownRevision: null,
          returned: [],
        },
      ],
    };
    const lostChanges = 3 + below(8);
    const states = [state];
    for (let step = 1; step <= lostChanges; step += 1) {
      kind = nextKind();
      state = changed(state, kind, start + step * hour, random);
      states.push(state);
    }
    const backup = states[below(3)] ?? state;
    const isGone = below(4) === 0;
    let served: Server | null = isGone ? null : backup;
    let now = start + 50 * hour;
    for (let left = isGone ? 0 : below(lostChanges + 4); left > 0; left -= 1) {
      kind = nextKind();
      if (served) served = changed(served, kind, now, random);
      now += hour;
    }
    if (served && served.task.revision > state.task.revision) passed += 1;
    const known = [0, 1, 2].map(() => below(states.length));
    const devices = known.map((step) => {
      const read = states[step];
      assert.ok(read);
      return (time: number, server: Server | null) =>
        sentBy(read, server, time - (start + (step + 0.5) * hour));
    });
    // The other person can have left since, also with the restore.
    const isMember = served?.task.assigneeId === mia || below(2) === 0;
    const member = (account: string) => account === me || isMember;
    const newest = states[Math.max(...known)];
    assert.ok(newest);
    const results = orders.map((order) => {
      const name = `seed ${seed}, known ${known.join(' ')}, order ${order.join(' ')}`;
      let server = served;
      let time = now;
      for (const index of [...order, ...order]) {
        const device = devices[index];
        assert.ok(device);
        time += 1000;
        const isAgain = time > now + 3000;
        const given = givenBack(server, device(time, server), time, member);
        assert.ok(!isAgain || !given.isRecorded, `${name}: again`);
        server = given.server;
      }
      assert.ok(server);
      const { task } = server;
      const priority = task.priority === 4 ? 1 : 4;
      const edit = applyTaskCommand(
        task,
        { kind: 'edit', fields: { priority } },
        {
          role: 'owner',
          member,
          automaticId: null,
          at: new Date(time).toISOString(),
          fieldRevisions: {},
        },
      );
      assert.equal(edit.kind, 'applied', name);
      assert.ok(
        task.state === 'open' ||
          server.completions.some(
            ({ occurrenceId }) => occurrenceId === task.occurrenceId,
          ),
        name,
      );
      const expected: Record<string, unknown> = Object.fromEntries(
        groups.flatMap((fields) =>
          Object.entries(
            valuesOf(newestOf(fields, newest, served, backup).task, fields),
          ),
        ),
      );
      if (expected.assigneeId === mia && !isMember) expected.assigneeId = null;
      const reminders = newestOf(['reminders'], newest, served, backup);
      const fitting = reminders.task.reminders.filter(
        () => task.due?.time !== undefined,
      );
      // A date with no time ends the reminders of the server for good.
      const mayMiss =
        reminders === served &&
        known.some((step) => states[step]?.task.due?.time === undefined);
      expected.reminders = fitting
        .filter(
          ({ id }) => !mayMiss || task.reminders.some((row) => row.id === id),
        )
        .toSorted((a, b) => (a.id < b.id ? -1 : 1));
      assert.deepEqual(valuesOf(task, groups.flat()), expected, name);
      const dates = datesOf(server);
      const { due, state: progress } = task;
      if (newestOf(['due'], newest, served, backup) === newest)
        assert.deepEqual(dates, datesOf(newest), name);
      else if (progress === 'open' && due && served)
        assert.deepEqual(
          dates.filter((day) => day >= due.date),
          datesOf(served).filter((day) => day >= due.date),
          name,
        );
      return { name, dates };
    });
    for (const { name, dates } of results)
      assert.deepEqual(dates, results[0]?.dates, name);
  }
  // In many rounds the server passed the revision of each device.
  assert.ok(passed > rounds / 20, String(passed));
});
