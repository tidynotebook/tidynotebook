import assert from 'node:assert/strict';
import test, { type TestContext } from 'node:test';
import { Window } from 'happy-dom';
import { act, createElement } from 'react';
import type { Task } from '@tidynotebook/core';
import { taskKey, type CompletionFeedback } from './completion-feedback.ts';
import { useTaskCount, useTaskRows } from './use-task-rows.ts';

const page = new Window({ url: 'https://notes.example' });
for (const [name, value] of Object.entries({
  window: page,
  document: page.document,
  navigator: page.navigator,
  IS_REACT_ACT_ENVIRONMENT: true,
}))
  Object.defineProperty(globalThis, name, { value, configurable: true });
const { createRoot } = await import('react-dom/client');
const { useNow } = await import('../../shell/now.ts');

const taskOf = (id: string, date: string | null = null): Task => ({
  id,
  title: id,
  description: '',
  workspaceId: 'mine',
  position: id,
  occurrenceId: 'occurrence',
  revision: 1,
  state: 'open',
  assigneeId: null,
  createdBy: 'me',
  createdByGrant: null,
  due: date === null ? null : { date },
  repeat: null,
  priority: 4,
  reminders: [],
  source: null,
  trashedAt: null,
  trashToken: null,
});
const third = taskOf('third', '2026-12-03');
const fourth = taskOf('fourth', '2026-12-04');
const inbox = taskOf('inbox');
const utc = () => 'UTC';
const kiritimati = () => 'Pacific/Kiritimati';
const evening = Date.parse('2026-12-03T23:59:50Z');

type Input = Parameters<typeof useTaskRows>[0];
const noCompletions: Input['completions'] = [];
const start: Input = {
  list: 'today',
  tasks: [fourth, third, inbox],
  completions: noCompletions,
  attempts: new Map(),
  account: 'me',
  now: evening,
  zone: 'UTC',
  zoneOf: utc,
  sort: 'default',
  spaces: undefined,
};

/** Draws the rows and the count of a list, as the page and the sidebar do. */
function draw(t: TestContext, clock?: () => number) {
  let shown: ReturnType<typeof useTaskRows> | undefined;
  let count: number | null = null;
  function List(input: Input) {
    const now = useNow();
    const read = clock ? { ...input, now } : input;
    shown = useTaskRows(read);
    count = useTaskCount({ ...read, loading: false });
    return null;
  }
  const root = createRoot(document.createElement('div'));
  t.after(() => act(async () => root.unmount()));
  return {
    show: (change: Partial<Input> = {}) =>
      act(async () =>
        root.render(createElement(List, { ...start, ...change })),
      ),
    ids: () => shown?.rows.map(({ task }) => task.id),
    rows: () => shown?.rows,
    groups: () => shown?.groups.map(([group]) => group),
    count: () => count,
  };
}

await test('a draw with no change keeps the sorted rows', async (t) => {
  const list = draw(t);
  await list.show();
  const rows = list.rows();
  assert.deepEqual(list.ids(), ['third']);
  assert.equal(list.count(), 1);
  await list.show();
  assert.equal(list.rows(), rows);
});

await test('the rows and the count change at midnight', async (t) => {
  const list = draw(t);
  await list.show();
  await list.show({ now: evening + 20_000 });
  assert.deepEqual(list.ids(), ['third', 'fourth']);
  assert.deepEqual(list.groups(), ['Overdue', 'Today']);
  assert.equal(list.count(), 2);
});

await test('the rows and the count follow a new time zone', async (t) => {
  const list = draw(t);
  await list.show();
  await list.show({ zone: 'Pacific/Kiritimati', zoneOf: kiritimati });
  assert.deepEqual(list.ids(), ['third', 'fourth']);
  assert.equal(list.count(), 2);
});

await test('the rows and the count follow the clock after a sleep', async (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: evening });
  const list = draw(t, Date.now);
  await list.show();
  assert.deepEqual(list.ids(), ['third']);
  t.mock.timers.setTime(evening + 8 * 60 * 60 * 1000);
  await act(async () => {
    page.document.dispatchEvent(new page.Event('visibilitychange'));
  });
  assert.deepEqual(list.ids(), ['third', 'fourth']);
  assert.equal(list.count(), 2);
});

await test('the rows and the count follow the list, the order and the workspace', async (t) => {
  const list = draw(t);
  await list.show();
  await list.show({ list: 'inbox' });
  assert.deepEqual(list.ids(), ['inbox']);
  await list.show({ list: 'upcoming' });
  assert.deepEqual(list.ids(), ['fourth']);
  const pair = [taskOf('b'), taskOf('a')];
  await list.show({ list: 'inbox', tasks: pair, sort: 'title-asc' });
  assert.deepEqual(list.ids(), ['a', 'b']);
  assert.equal(list.count(), 2);
  await list.show({ list: 'inbox', tasks: pair, sort: 'title-desc' });
  assert.deepEqual(list.ids(), ['b', 'a']);
  await list.show({ list: 'inbox', tasks: [], sort: 'title-desc' });
  assert.deepEqual(list.ids(), []);
  assert.equal(list.count(), 0);
  const mine = { ...inbox, assigneeId: 'me' };
  const assigned = { list: 'assigned-to-me', tasks: [mine] } as const;
  await list.show(assigned);
  assert.equal(list.count(), 1);
  await list.show({ ...assigned, account: 'other' });
  assert.deepEqual(list.ids(), []);
  assert.equal(list.count(), 0);
});

await test('a check that starts and ends in place is never kept', async (t) => {
  const list = draw(t);
  const attempts = new Map<
    string,
    CompletionFeedback['attempts'] extends ReadonlyMap<string, infer A>
      ? A
      : never
  >();
  const done: Task = { ...third, state: 'completed' };
  await list.show({ attempts });
  const settled = { attempts, tasks: [done, fourth, inbox] };
  attempts.set(taskKey(third), {
    task: third,
    phase: 'leaving',
    completionId: 'done',
    mutationId: 'complete',
    save: () => Promise.resolve(true),
    reopen: () => Promise.resolve(true),
    onExit() {},
    saved: Promise.resolve(true),
    ready: true,
  });
  await list.show(settled);
  assert.deepEqual(list.ids(), ['third']);
  attempts.clear();
  await list.show(settled);
  assert.deepEqual(list.ids(), []);
});
