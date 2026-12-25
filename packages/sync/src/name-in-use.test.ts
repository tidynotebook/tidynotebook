import assert from 'node:assert/strict';
import test from 'node:test';
import { normalizePath, type ChangesetInput } from '@tidynotebook/core';
import { FakeStore } from '../test-data/fake-store.ts';
import type { HeldPath, QueueEntry } from './local-port.ts';
import { numberedPath } from './name-in-use.ts';
import {
  pushQueue,
  type PushOutcome,
  type QueueNetwork,
  type DayNotes,
  type SyncContext,
  type SyncNotice,
} from './queue.ts';

const accountId = 'me';
const workspaceId = 'area';

const save = (
  fileId: string,
  id: string,
  options: {
    head?: string;
    parent?: string;
    path?: string;
    deleted?: boolean;
    restoredFrom?: string;
  } = {},
): QueueEntry => ({
  accountId,
  state: 'pending',
  digest: null,
  errorCode: null,
  input: {
    workspaceId,
    mutationId: `save-${id}`,
    deviceId: 'device',
    expectedHeads: { [fileId]: options.head ?? null },
    revisions: [
      {
        id,
        fileId,
        parents: options.parent === undefined ? [] : [options.parent],
        path: options.path ?? 'New note.md',
        deleted: options.deleted ?? false,
        content: {
          kind: 'markdown',
          document: {
            work: { kind: 'update', update: new TextEncoder().encode(id) },
            epoch: 1,
            observed: new Uint8Array(),
          },
        },
        clientTime: '2026-12-25T10:00:00.000Z',
        message: null,
        restoredFrom: options.restoredFrom ?? null,
      },
    ],
  },
});

/**
 * A server that holds the names in `taken`. It checks the last name of each
 * note, and a refusal names every note of the request.
 */
function server(taken: readonly string[]) {
  const sent: string[][] = [];
  const net: QueueNetwork = {
    prepareCommit: async (input) => JSON.stringify(input.revisions),
    mutationReceipt: async () => ({
      ok: true,
      value: { status: 'absent', accepted: null },
    }),
    commit: async (input: ChangesetInput) => {
      sent.push(input.revisions.map(({ id, path }) => `${id}: ${path}`));
      const last = new Map(input.revisions.map((r) => [r.fileId, r.path]));
      const paths = [...last.values()];
      const code = paths.some((path) => !normalizePath(path).ok)
        ? 'invalid_path'
        : paths.some((path) => taken.includes(path))
          ? 'path_conflict'
          : null;
      if (code !== null)
        return {
          ok: false,
          problem: { status: 409, code, fileIds: [...last.keys()] },
        };
      return {
        ok: true,
        value: {
          mutationId: input.mutationId,
          revisionIds: input.revisions.map(({ id }) => id),
          revisions: [],
          cursor: '1',
          superseded: [],
        },
      };
    },
  };
  return { net, sent };
}

/** Runs one push. The pull brings the names in `known`. */
async function push(
  store: FakeStore,
  net: QueueNetwork,
  known: readonly (string | HeldPath)[],
  options: Partial<Pick<SyncContext, 'dayNotes' | 'sleep' | 'clock'>> & {
    readonly pulled?: PushOutcome;
  } = {},
) {
  const notices: SyncNotice[] = [];
  store.listHeldPaths = async () => [
    ...known.map((path) =>
      typeof path === 'string' ? { fileId: `other ${path}`, path } : path,
    ),
    ...[...store.entries.values()].flatMap(({ input }) =>
      input.revisions.map(({ fileId, path }) => ({ fileId, path })),
    ),
  ];
  const outcome = await pushQueue(
    store,
    accountId,
    workspaceId,
    net,
    {
      signal: new AbortController().signal,
      sleep: options.sleep ?? (async () => {}),
      clock: options.clock ?? (() => Date.parse('2026-12-25T10:05:00.000Z')),
      random: () => 0,
      id: () => 'id',
      announce: (notice) => notices.push(notice),
      dayNotes: options.dayNotes,
    },
    async () => options.pulled ?? 'done',
  );
  return { outcome, notices, kinds: notices.map(({ kind }) => kind) };
}

/** A store with these saves in its queue. */
function queued(...entries: QueueEntry[]): FakeStore {
  const store = new FakeStore();
  for (const entry of entries) store.enqueue(entry);
  return store;
}

const nothingWaits = (store: FakeStore): void => {
  assert.equal(store.entries.size, 0);
  assert.equal(store.recovery.length, 0);
};

await test('a new note whose name is in use gets the next free name', async () => {
  const taken = ['New note.md', 'new note 2.md'];
  const store = queued(save('mine', 'first'));
  const { net, sent } = server(taken);
  const { outcome, kinds } = await push(store, net, taken);
  assert.equal(outcome, 'done');
  assert.deepEqual(sent, [['first: New note.md'], ['first: New note 3.md']]);
  assert.deepEqual(kinds, ['pushed']);
  nothingWaits(store);
});

await test('one more request sends every save, and only the refused notes get a number', async () => {
  const taken = ['New note.md', 'Plan.md'];
  const store = queued(
    save('mine', 'first'),
    save('other', 'other', { path: 'Other.md' }),
    save('mine', 'second', { parent: 'first' }),
    save('plan', 'plan', { path: 'Plan.md' }),
  );
  const { net, sent } = server(taken);
  await push(store, net, taken);
  assert.deepEqual(sent.slice(1), [
    [
      'first: New note 2.md',
      'other: Other.md',
      'second: New note 2.md',
      'plan: Plan 2.md',
    ],
  ]);
  nothingWaits(store);
});

await test('a note that took a used name after its first save gets a number', async () => {
  const taken = ['Trip.md'];
  const store = queued(
    save('mine', 'first'),
    save('mine', 'second', { parent: 'first', path: 'Trip.md' }),
  );
  const { net, sent } = server(taken);
  await push(store, net, taken);
  assert.deepEqual(sent.at(-1), ['first: Trip 2.md', 'second: Trip 2.md']);
  nothingWaits(store);
});

await test('a name that the person chose since then stays', async () => {
  const taken = ['New note.md'];
  const store = queued(
    { ...save('mine', 'first'), state: 'sending', digest: 'old' },
    save('mine', 'second', { parent: 'first', path: 'Shopping.md' }),
  );
  const { net, sent } = server(taken);
  await push(store, net, taken);
  assert.deepEqual(sent.at(-1), ['first: Shopping.md', 'second: Shopping.md']);
  nothingWaits(store);
});

await test('a pull that does not show the other note still ends with a free name', async () => {
  const store = queued(
    save('mine', 'first'),
    save('other', 'other', { path: 'Other.md' }),
  );
  const { net, sent } = server(['New note.md', 'New note 2.md']);
  await push(store, net, []);
  assert.deepEqual(sent.flat().slice(-2), [
    'first: New note 3.md',
    'other: Other.md',
  ]);
  nothingWaits(store);
});

await test('the number that the app gave counts on, and the number of a person stays', async () => {
  for (const [name, free] of [
    ['Trip', 'Trip 4'],
    ['Chapter 12', 'Chapter 12 4'],
  ] as const) {
    const store = queued(save('mine', 'first', { path: `${name}.md` }));
    const taken = [`${name}.md`, `${name} 2.md`, `${name} 3.md`];
    const { net, sent } = server(taken);
    await push(store, net, []);
    assert.deepEqual(sent.at(-1), [`first: ${free}.md`]);
    nothingWaits(store);
  }
});

await test('a name that stays in use goes to Needs attention, with no endless try', async () => {
  const names = Array.from({ length: 20 }, (_, n) => `New note ${n}.md`);
  const store = queued(save('mine', 'first'));
  const { net, sent } = server(['New note.md', ...names]);
  const { kinds } = await push(store, net, []);
  assert.equal(sent.length, 6);
  assert.deepEqual(kinds, ['preserved']);
  assert.equal(store.recovery.length, 1);
  assert.equal(store.recovery[0]?.code, 'path_conflict');
});

await test('a rename of a note that the server has waits for the person', async () => {
  const store = queued(
    save('mine', 'first', { head: 'head', path: 'Taken.md' }),
  );
  const { net, sent } = server(['Taken.md']);
  await push(store, net, ['Taken.md']);
  assert.equal(sent.length, 1);
  assert.equal(store.recovery[0]?.code, 'path_conflict');
});

await test('a restored note whose name is in use now gets a free one', async () => {
  const store = queued(
    save('mine', 'gone', { head: 'head', path: 'Plan.md', deleted: true }),
    save('mine', 'back', {
      head: 'head',
      parent: 'gone',
      path: 'Plan.md',
      restoredFrom: 'gone',
    }),
  );
  const { net, sent } = server(['Plan.md']);
  await push(store, net, ['Plan.md']);
  assert.match(sent.at(-1)?.at(-1) ?? '', /^back: Plan 2\.md$/);
  nothingWaits(store);
});

const day = 'Daily notes/2026-12-31.md';

const daysOf =
  (more: Partial<DayNotes> = {}) =>
  async (): Promise<DayNotes> => ({
    isDayPath: (path) => path === day,
    firstText: async () => '# Plan',
    whileUnused: (_fileId, remove) => remove(),
    ...more,
  });
const dayNotes = daysOf();

const secondDayNote = { kind: 'second-day-note', fileId: 'mine', path: day };

/** The day `day`, whose second note holds only the text of its template. */
function emptySecondDay(): FakeStore {
  const store = queued(save('mine', 'first', { path: day }));
  store.droppable = '# Plan';
  return store;
}

const second = 'first: Daily notes/2026-12-31 2.md';

await test('a second note of a day gets a free name, and the app hears of it', async () => {
  const taken = [day, 'Daily notes/2026-12-31 2.md'];
  const store = queued(save('mine', 'first', { path: day }));
  const { net, sent } = server(taken);
  const { notices } = await push(store, net, [day], { dayNotes });
  assert.deepEqual(sent, [
    [`first: ${day}`],
    ['first: Daily notes/2026-12-31 2.md'],
    ['first: Daily notes/2026-12-31 3.md'],
  ]);
  assert.deepEqual(notices[0], secondDayNote);
  nothingWaits(store);
});

await test('a number that an earlier pass gave to a note of a day counts on', async () => {
  const path = 'Daily notes/2026-12-31 2.md';
  const store = queued(save('mine', 'first', { path }));
  const { net, sent } = server([day, path]);
  await push(store, net, [day, path], { dayNotes });
  assert.deepEqual(sent.at(-1), ['first: Daily notes/2026-12-31 3.md']);
  nothingWaits(store);
});

await test('a note of a day gets a free name when the app cannot load its days', async () => {
  const store = queued(save('mine', 'first', { path: day }));
  const { net, sent } = server([day]);
  const { notices } = await push(store, net, [day], {
    dayNotes: () => Promise.reject(new Error('No code.')),
  });
  assert.deepEqual(sent.at(-1), ['first: Daily notes/2026-12-31 2.md']);
  assert.ok(notices.every(({ kind }) => kind !== 'second-day-note'));
  nothingWaits(store);
});

await test('a second note of a day with only the text of its template goes away', async () => {
  const store = emptySecondDay();
  const { net, sent } = server([day]);
  const { outcome, notices } = await push(store, net, [day], { dayNotes });
  assert.equal(outcome, 'done');
  assert.deepEqual(sent, [[`first: ${day}`]]);
  assert.deepEqual(notices, []);
  nothingWaits(store);
});

await test('an empty second note of a day stays while it is in use or new', async () => {
  for (const options of [
    { dayNotes: daysOf({ whileUnused: async () => {} }) },
    { dayNotes, clock: () => Date.parse('2026-12-25T10:00:59.000Z') },
  ]) {
    const store = emptySecondDay();
    const { net, sent } = server([day]);
    const { notices } = await push(store, net, [day], options);
    assert.deepEqual(sent.at(-1), [second]);
    assert.deepEqual(notices[0], secondDayNote);
    nothingWaits(store);
  }
});

await test('a note that left the name of the day meanwhile stays, with no message', async () => {
  const other = 'Daily notes/2026-12-30.md';
  const store = queued(
    {
      ...save('mine', 'first', { path: day }),
      state: 'sending',
      digest: 'old',
    },
    save('mine', 'second', { parent: 'first', path: other }),
  );
  store.droppable = '# Plan';
  const { net, sent } = server([day]);
  const { notices } = await push(store, net, [day], {
    dayNotes: daysOf({ isDayPath: (path) => path === day || path === other }),
  });
  assert.deepEqual(sent.at(-1), [`first: ${other}`, `second: ${other}`]);
  assert.ok(notices.every(({ kind }) => kind !== 'second-day-note'));
  nothingWaits(store);
});

/** The server `net`, where the save `id` frees each name when it goes up. */
const freedBy = (
  net: QueueNetwork,
  taken: string[],
  id: string,
): QueueNetwork => ({
  ...net,
  commit: async (input, signal) => {
    if (input.revisions.some((revision) => revision.id === id))
      taken.length = 0;
    return net.commit(input, signal);
  },
});

const at = (time: string) => () => Date.parse(`2026-12-25T${time}.000Z`);

for (const [change, more] of [
  ['another name', { path: 'Party.md' }],
  ['a move to Trash', { deleted: true, path: day }],
] as const)
  await test(`a new note takes the name that the other note leaves with ${change}`, async () => {
    const store = queued(
      save('mine', 'first', { path: day }),
      save(`other ${day}`, 'leaves', { head: 'head', ...more }),
    );
    store.entries.set('save-first', {
      ...save('mine', 'first', { path: day }),
      state: 'sending',
      digest: 'old',
    });
    const taken = [day];
    const { net, sent } = server(taken);
    const { notices } = await push(
      store,
      freedBy(net, taken, 'leaves'),
      [day],
      { dayNotes },
    );
    assert.deepEqual(sent, [
      [`first: ${day}`],
      [`leaves: ${more.path}`],
      [`first: ${day}`],
    ]);
    assert.ok(notices.every(({ kind }) => kind !== 'second-day-note'));
    nothingWaits(store);
  });

await test('a new note waits one minute for a name that the open editor leaves', async () => {
  const known = [day, { fileId: `other ${day}`, path: 'Party.md' }];
  const store = queued(
    save('mine', 'first', { path: day }),
    save('third', 'third', { path: 'Third.md' }),
  );
  const { net, sent } = server([day]);
  const clock = at('10:00:05');
  const first = await push(store, net, known, { dayNotes, clock });
  assert.equal(first.outcome, 'held');
  assert.ok(sent.some((names) => names.join() === 'third: Third.md'));
  assert.deepEqual([...store.entries.keys()], ['save-first']);
  assert.equal(store.recovery.length, 0);
  await push(store, net, known, { dayNotes, clock: at('10:01:05') });
  assert.deepEqual(sent.at(-1), [second]);
  nothingWaits(store);
});

await test('a new note takes a free name when the other save never goes up', async () => {
  const store = queued(
    save('mine', 'first', { path: day }),
    save(`other ${day}`, 'large', { head: 'head', path: 'Party.md' }),
    save('third', 'third', { path: 'Third.md' }),
  );
  const { net, sent } = server([day]);
  const commit: QueueNetwork['commit'] = async (input, signal) =>
    input.revisions.some(({ id }) => id === 'large')
      ? {
          ok: false,
          problem: { status: 413, code: 'request_too_large', fileIds: [] },
        }
      : net.commit(input, signal);
  const alone = { ...save('mine', 'first', { path: day }), digest: 'old' };
  store.entries.set('save-first', { ...alone, state: 'sending' });
  for (const time of ['10:05:00', '10:05:15'])
    await push(store, { ...net, commit }, [day], { dayNotes, clock: at(time) });
  assert.deepEqual(sent, [[`first: ${day}`], [`first: ${day}`]]);
  await push(store, { ...net, commit }, [day], {
    dayNotes,
    clock: at('10:06:15'),
  });
  assert.deepEqual(sent.at(-1), [second]);
  assert.equal(store.entries.has('save-first'), false);
  assert.equal(store.recovery.length, 0);
});

await test('other saves that go up do not use up the waits of a new note', async () => {
  const known = [day, { fileId: `other ${day}`, path: 'Party.md' }];
  const store = queued(save('mine', 'first', { path: day }));
  const { net, sent } = server([day]);
  const pushAt = (time: string) =>
    push(store, net, known, { dayNotes, clock: at(`10:00:${time}`) });
  await pushAt('01');
  for (const time of ['03', '05', '07', '16']) {
    store.enqueue(save(time, time, { path: `${time}.md` }));
    await pushAt(time);
    assert.deepEqual([...store.entries.keys()], ['save-first'], time);
  }
  assert.equal(store.entries.get('save-first')?.failed?.count, 2);
  assert.ok(sent.every((names) => !names.includes(second)));
});

await test('a new note takes a free name when the server refuses the other name', async () => {
  const store = queued(
    save('mine', 'first', { path: day }),
    save(`other ${day}`, 'refused', { head: 'head', path: 'Taken.md' }),
    save('third', 'third', { path: 'Third.md' }),
  );
  const { net, sent } = server([day, 'Taken.md']);
  await push(store, net, [day, 'Taken.md'], { dayNotes });
  assert.deepEqual(sent.slice(-3), [
    ['third: Third.md'],
    [`first: ${day}`],
    [second],
  ]);
  assert.equal(store.entries.has('save-first'), false);
  assert.deepEqual(
    store.recovery.map(({ code }) => code),
    ['path_conflict'],
  );
});

await test('two new notes that take the name of each other do not wait', async () => {
  const pair = ['A.md', 'B.md'];
  const store = queued(
    save('a', 'a1', { path: 'A.md' }),
    save('b', 'b1', { path: 'B.md' }),
    save('a', 'a2', { parent: 'a1', path: 'B.md' }),
    save('b', 'b2', { parent: 'b1', path: 'A.md' }),
  );
  const { net, sent } = server(pair);
  const { outcome } = await push(store, net, pair);
  assert.equal(outcome, 'done');
  assert.deepEqual(sent.at(-1), [
    'a1: B 2.md',
    'b1: A 2.md',
    'a2: B 2.md',
    'b2: A 2.md',
  ]);
  nothingWaits(store);
});

await test('a load of the days that never ends holds the queue for a limited time', async () => {
  const store = queued(save('mine', 'first', { path: day }));
  const { net, sent } = server([day]);
  const waits: number[] = [];
  await push(store, net, [day], {
    dayNotes: () => new Promise(() => {}),
    sleep: async (ms) => {
      waits.push(ms);
    },
  });
  assert.deepEqual(waits, [3_000]);
  assert.deepEqual(sent.at(-1), [second]);
  nothingWaits(store);
});

await test('a name that can be no day does not load the days', async () => {
  const store = queued(save('mine', 'first', { path: 'Plan 2.md' }));
  const { net, sent } = server(['Plan 2.md']);
  let loads = 0;
  await push(store, net, ['Plan 2.md'], {
    dayNotes: () => {
      loads += 1;
      return dayNotes();
    },
  });
  assert.equal(loads, 0);
  assert.deepEqual(sent.at(-1), ['first: Plan 2 2.md']);
});

await test('a new note keeps its save when the pull has no connection', async () => {
  const store = queued(save('mine', 'first'));
  const { net } = server(['New note.md']);
  const { outcome } = await push(store, net, [], { pulled: 'deferred' });
  assert.equal(outcome, 'deferred');
  assert.equal(store.entries.size, 1);
  assert.equal(store.recovery.length, 0);
});

await test('a name of the greatest length gets a number that the server takes', async () => {
  const path = `Work/${'é'.repeat(126)}.md`;
  const store = queued(save('mine', 'first', { path }));
  const { net, sent } = server([path]);
  await push(store, net, [path]);
  assert.deepEqual(sent.at(-1), [`first: Work/${'é'.repeat(125)} 2.md`]);
  nothingWaits(store);
});

await test('a free name counts from two and ignores the case', () => {
  const names: [string, string[], string][] = [
    ['a/Plan.md', ['a/plan 2.md'], 'a/Plan 3.md'],
    ['Plan', [], 'Plan 2'],
    ['a/New note 2.md', ['a/New note 2.md'], 'a/New note 3.md'],
    ['Chapter 12.md', ['Chapter.md', 'Chapter 12.md'], 'Chapter 12 2.md'],
    ['New note 2026.md', ['New note 2026.md'], 'New note 2026 2.md'],
  ];
  for (const [path, taken, free] of names)
    assert.equal(numberedPath(path, taken), free);
});
