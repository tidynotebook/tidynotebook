import assert from 'node:assert/strict';
import test from 'node:test';
import { Window } from 'happy-dom';
import { act, createElement } from 'react';
import type { Task } from '@tidynotebook/core';
import { taskKey } from './completion-feedback.ts';
import { useTaskPicks, type TaskPicks } from './use-task-picks.ts';

const page = new Window({ url: 'https://notes.example' });
for (const [name, value] of Object.entries({
  window: page,
  document: page.document,
  navigator: page.navigator,
  IS_REACT_ACT_ENVIRONMENT: true,
}))
  Object.defineProperty(globalThis, name, { value, configurable: true });
const { createRoot } = await import('react-dom/client');

const taskOf = (id: string, workspaceId = 'mine'): Task => ({
  id,
  title: id,
  description: '',
  workspaceId,
  position: id,
  occurrenceId: 'occurrence',
  revision: 1,
  state: 'open',
  assigneeId: null,
  createdBy: 'owner',
  createdByGrant: null,
  due: null,
  repeat: null,
  priority: 4,
  reminders: [],
  source: null,
  trashedAt: null,
  trashToken: null,
});
const [a, b, c] = [taskOf('a'), taskOf('b'), taskOf('c')];
const shared = taskOf('s', 'shared');

/** The picks of a list with these tasks, as the page draws them. */
async function draw(t: { after: (run: () => Promise<void>) => void }) {
  let picks: TaskPicks | undefined;
  function List({ tasks }: { tasks: readonly Task[] }) {
    picks = useTaskPicks(
      [['', tasks.map((task) => ({ task }))]],
      (task) => task.workspaceId === 'shared',
    );
    return null;
  }
  const root = createRoot(document.createElement('div'));
  t.after(() => act(async () => root.unmount()));
  const now = () => {
    assert.ok(picks);
    return picks;
  };
  return {
    show: (tasks: readonly Task[]) =>
      act(async () => root.render(createElement(List, { tasks }))),
    act: (run: (picks: TaskPicks) => void) => act(async () => run(now())),
    ids: () =>
      now()
        .tasks()
        .map(({ id }) => id),
    targets: (task: Task) =>
      now()
        .targets(task)
        .map(({ id }) => id),
  };
}

await test('a range and the full list leave out a task that is read only', async (t) => {
  const list = await draw(t);
  await list.show([a, shared, b, c]);
  await list.act((picks) => picks.range(taskKey(b), taskKey(a)));
  assert.deepEqual(list.ids(), ['a', 'b']);
  await list.act((picks) => picks.all());
  assert.deepEqual(list.ids(), ['a', 'b', 'c']);
  await list.act((picks) => picks.toggle(shared));
  assert.deepEqual(list.ids(), ['a', 'b', 'c']);
});

await test('an action from a picked row changes all of them, and from another row only that one', async (t) => {
  const list = await draw(t);
  await list.show([a, b, c]);
  await list.act((picks) => picks.toggle(c, taskKey(a)));
  assert.deepEqual(list.targets(c), ['a', 'c']);
  assert.deepEqual(list.targets(b), ['b']);
});

await test('a task that left the list is not picked when it comes back', async (t) => {
  const list = await draw(t);
  await list.show([a, b, c]);
  await list.act((picks) => picks.all());
  await list.show([a, c]);
  assert.deepEqual(list.ids(), ['a', 'c']);
  await list.show([a, b, c]);
  assert.deepEqual(list.ids(), ['a', 'c']);
});

await test('a dropped task leaves the selection and stays in the list', async (t) => {
  const list = await draw(t);
  await list.show([a, shared, b, c]);
  let drop: TaskPicks['drop'] | undefined;
  await list.act((picks) => {
    assert.equal(picks.can(a), true);
    assert.equal(picks.can(shared), false);
    drop = picks.drop;
    picks.all();
  });
  // The change ends after the list drew again.
  await list.act(() => drop?.([b]));
  assert.deepEqual(list.ids(), ['a', 'c']);
});

await test('a change of many tasks leaves out a task that left the selection', async (t) => {
  const list = await draw(t);
  await list.show([a, b, c]);
  await list.act((picks) => picks.all());
  await list.show([a, c]);
  await list.act((picks) => {
    assert.deepEqual(picks.still([a, b, c]), [a, c]);
    assert.deepEqual(picks.still([b]), [b]);
  });
});
