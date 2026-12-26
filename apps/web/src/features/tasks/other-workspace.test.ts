/** The tasks of all workspaces in one list, which stays while one is open. */
import assert from 'node:assert/strict';
import test, { type TestContext } from 'node:test';
import { Window } from 'happy-dom';
import { act, createElement, useContext, type ReactNode } from 'react';
import {
  MemoryRouter,
  Route,
  Routes,
  useLocation,
  useNavigate,
} from 'react-router';
import { configureClient, type Workspace } from '@tidynotebook/api-client';
import {
  floatingTimeAt,
  type Task,
  type TaskCompletion,
} from '@tidynotebook/core';
import { FrameSideTarget } from '@tidynotebook/ui';
import type {
  LocalChange,
  LocalStore,
  TaskQueueEntry,
} from '@tidynotebook/sync';
import { SessionContext } from '../../app/session-context.ts';
import { StoreContext } from '../../app/store-context.ts';
import { WorkspaceContext } from '../../app/workspace-context.ts';
import { readCachedAccount } from '../../lib/cached-account.ts';
import { openNewTask } from './kept-row-draft.ts';
import { applyPendingTasks } from './pending-commands.ts';
import { TasksView } from './tasks-page.tsx';

const page = new Window({ url: 'https://notes.example.test/' });
for (const [name, value] of Object.entries({
  window: page,
  document: page.document,
  navigator: page.navigator,
  localStorage: page.localStorage,
  sessionStorage: page.sessionStorage,
  CSS: page.CSS,
  Event: page.Event,
  KeyboardEvent: page.KeyboardEvent,
  Node: page.Node,
  Element: page.Element,
  HTMLElement: page.HTMLElement,
  HTMLInputElement: page.HTMLInputElement,
  HTMLTextAreaElement: page.HTMLTextAreaElement,
  MutationObserver: page.MutationObserver,
  ResizeObserver: page.ResizeObserver,
  getComputedStyle: page.getComputedStyle.bind(page),
  matchMedia: page.matchMedia.bind(page),
  requestAnimationFrame: page.requestAnimationFrame.bind(page),
  cancelAnimationFrame: page.cancelAnimationFrame.bind(page),
  IS_REACT_ACT_ENVIRONMENT: true,
}))
  Object.defineProperty(globalThis, name, { value, configurable: true });
const { createRoot } = await import('react-dom/client');

const isStore = (store: unknown): store is LocalStore =>
  typeof store === 'object' && store !== null && 'tasks' in store;

const taskOf = (id: string, workspaceId: string): Task => ({
  id,
  title: id,
  description: '',
  workspaceId,
  position: id,
  occurrenceId: crypto.randomUUID(),
  revision: 1,
  state: 'open',
  assigneeId: 'me',
  createdBy: 'me',
  createdByGrant: null,
  due: { date: floatingTimeAt(Date.now(), 'UTC').date },
  repeat: null,
  priority: 4,
  reminders: [],
  source: null,
  trashedAt: null,
  trashToken: null,
  createdAt: '2026-01-05T10:00:00.000Z',
});
const allTasks = [
  taskOf('Apple', 'alpha'),
  taskOf('Berry', 'beta'),
  taskOf('Grape', 'gamma'),
];
/** A workspace of the person, or `<id>:viewer` when the person only reads it. */
const workspace = (words: string): Workspace => ({
  workspaceId: words.replace(':viewer', ''),
  name: words.replace(':viewer', ''),
  role: words.endsWith(':viewer') ? 'viewer' : 'owner',
  personal: false,
});

async function openToday(t: TestContext) {
  const asked: string[] = [];
  /** The answers of the server: a task, or `null` for a deleted one. */
  const server = new Map<string, Task | null>();
  t.mock.method(globalThis, 'fetch', async (request: Request | string) => {
    const url = typeof request === 'string' ? request : request.url;
    asked.push(url);
    const id = /\/tasks\/(\w+)$/.exec(url)?.[1] ?? '';
    if (server.has(id)) {
      const task = server.get(id);
      return task
        ? Response.json({ task })
        : Response.json({ status: 404, title: 'No task' }, { status: 404 });
    }
    return Response.json({ status: 503, title: 'No answer' }, { status: 503 });
  });
  configureClient('https://notes.example.test', undefined);
  let tasks = allTasks;
  let completions: TaskCompletion[] = [];
  /** The tasks that the lists of this device do not have. */
  const unlisted = new Set<string>();
  /** Whether each read of the store still runs. */
  let isStalled = false;
  /** Whether each read of the store fails. */
  let isBroken = false;
  let notePath = 'Food/Jam recipe.md';
  /** What a read of the note `jam` waits for. */
  let held = Promise.resolve();
  const queue: (TaskQueueEntry & { workspaceId: string })[] = [];
  const listeners = new Set<(change: LocalChange) => void>();
  const tell = (
    accountId: string,
    workspaceId: string,
    change: Pick<LocalChange, 'fileId' | 'kind'> = {
      fileId: null,
      kind: 'queue',
    },
  ) => {
    for (const listener of listeners)
      listener({ accountId, workspaceId, ...change });
  };
  const fake: unknown = {
    deviceId: 'device',
    subscribe: (listener: (change: LocalChange) => void) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    readCursor: () => Promise.resolve(null),
    readWorkspaceFiles: async (
      _account: string,
      workspaceId: string,
      [fileId]: readonly string[],
    ) => {
      if (fileId === 'jam') await held;
      const path = fileId === 'plum' ? 'Food/Plums.md' : notePath;
      return { files: workspaceId === 'beta' ? [{ path }] : [] };
    },
    tasks: {
      readView: (_account: string, workspaceId: string, list?: string) =>
        isBroken
          ? Promise.reject(new Error('No storage'))
          : isStalled
            ? new Promise(() => undefined)
            : Promise.resolve({
                tasks: tasks.filter(
                  (task) =>
                    task.workspaceId === workspaceId &&
                    (!list ||
                      (task.state === 'open' && !unlisted.has(task.id))),
                ),
                completions: list
                  ? []
                  : completions.filter((item) =>
                      tasks.some(
                        (task) =>
                          task.id === item.taskId &&
                          task.workspaceId === workspaceId,
                      ),
                    ),
                queue: queue.filter(
                  (entry) => entry.workspaceId === workspaceId,
                ),
                source: 'synced',
              }),
      enqueue: (
        accountId: string,
        workspaceId: string,
        command: TaskQueueEntry['command'],
      ) => {
        queue.push({
          workspaceId,
          command,
          mutationId: command.body.mutationId,
          createdAt: new Date().toISOString(),
          sequence: queue.length,
          refusal: null,
          digest: '',
          conflicts: [],
        });
        tell(accountId, workspaceId);
        return Promise.resolve();
      },
    },
  };
  assert.ok(isStore(fake));
  const store = fake;
  const account = readCachedAccount(
    JSON.stringify({
      accountId: 'me',
      preferences: {
        appearance: 'system',
        tasks: {
          timeZone: 'UTC',
          timeZoneAutomatic: false,
          allWorkspaces: true,
        },
      },
    }),
  );
  assert.ok(account);
  const shown = account;
  let address = '';
  let go: (to: string) => unknown = () => undefined;
  function Place(): ReactNode {
    const { pathname, search } = useLocation();
    address = pathname + search;
    go = useNavigate();
    return null;
  }
  function App({ ids }: { readonly ids: readonly string[] }): ReactNode {
    const session = useContext(SessionContext);
    const spaces = useContext(WorkspaceContext);
    const local = useContext(StoreContext);
    return createElement(
      SessionContext.Provider,
      {
        value: {
          ...session,
          status: 'signed-in',
          account: shown,
          confirmed: true,
        },
      },
      createElement(
        WorkspaceContext.Provider,
        {
          value: {
            ...spaces,
            state: {
              status: 'ready',
              workspaceId: 'alpha',
              workspaces: ids.map(workspace),
              revision: ids.length,
              serverRevision: ids.length,
              failure: null,
            },
          },
        },
        createElement(
          StoreContext.Provider,
          { value: { ...local, store } },
          createElement(
            Routes,
            null,
            createElement(Route, {
              path: '/w/:workspaceId/tasks/:list/:taskId?',
              element: createElement(
                FrameSideTarget.Provider,
                { value: { element: side, overlay: false, visible: true } },
                createElement(TasksView),
              ),
            }),
          ),
          createElement(Place),
        ),
      ),
    );
  }
  const side = document.body.appendChild(document.createElement('div'));
  const root = createRoot(
    document.body.appendChild(document.createElement('div')),
  );
  t.after(() => act(async () => root.unmount()));
  const settled = async () => {
    for (let turn = 0; turn < 40; turn += 1)
      await new Promise((resolve) => setImmediate(resolve));
  };
  const show = (...ids: string[]) =>
    act(async () => {
      root.render(
        createElement(
          MemoryRouter,
          { initialEntries: ['/w/alpha/tasks/today'] },
          createElement(App, { ids }),
        ),
      );
      await settled();
    });
  return {
    show,
    row: (key: string) =>
      document.querySelector<HTMLElement>(`[data-task-row="${key}"]`),
    step: (run: () => void) =>
      act(async () => {
        run();
        await settled();
      }),
    address: () => address,
    go: (to: string) =>
      act(async () => {
        void go(to);
        await settled();
      }),
    side,
    asked: (part: string) => asked.filter((url) => url.includes(part)).length,
    stall: () => {
      isStalled = true;
    },
    /** The reads of the store fail, and then a change asks for one. */
    breakReads: () => {
      isBroken = true;
      tell('me', 'beta');
    },
    /** The reads of the note `jam` wait until the call of the answer. */
    holdNote: () => {
      let release = (): void => undefined;
      held = new Promise((resolve) => {
        release = resolve;
      });
      return release;
    },
    renameNote: (path: string) => {
      notePath = path;
      tell('me', 'beta', { fileId: 'jam', kind: 'file' });
    },
    refuse: (workspaceId: string, command: TaskQueueEntry['command']) => {
      queue.push({
        workspaceId,
        command,
        mutationId: command.body.mutationId,
        createdAt: new Date().toISOString(),
        sequence: queue.length,
        refusal: 'conflict',
        digest: '',
        conflicts: [],
      });
      tell('me', workspaceId);
    },
    enqueue: (command: TaskQueueEntry['command']) =>
      store.tasks.enqueue('me', 'beta', command),
    seenRevisions: () =>
      queue.flatMap(({ command }) =>
        command.operation === 'updateTask' ? [command.body.seenRevision] : [],
      ),
    /** The server took the changes, and the store has the answers. */
    answer: () => {
      const after = applyPendingTasks(
        tasks.map((task) => server.get(task.id) ?? task),
        completions,
        queue.splice(0),
        'me',
        'beta',
        'owner',
        () => 'UTC',
        Date.now(),
      );
      tasks = [...after.tasks];
      completions = [...after.completions];
      tell('me', 'beta');
    },
    /** The server has a task that this device does not have. */
    onServer: (task: Task) => server.set(task.id, task),
    /** Another device changed the task or deleted it. The lists lose it. */
    changedElsewhere: (id: string, fields: Partial<Task> | null) => {
      const task = tasks.find((found) => found.id === id);
      assert.ok(task);
      server.set(id, fields && { ...task, revision: 5, ...fields });
      unlisted.add(id);
      tell('me', task.workspaceId);
    },
  };
}

await test('a task of another workspace opens in the same list', async (t) => {
  const list = await openToday(t);
  await list.show('alpha', 'beta', 'gamma');
  const apple = list.row('alphaApple');
  const berry = list.row('betaBerry');
  assert.ok(apple && berry);
  await list.step(() => berry.click());
  assert.equal(list.address(), '/w/alpha/tasks/today/Berry?of=beta');
  assert.ok(list.row('betaBerry') === berry);
  await list.step(() => apple.click());
  assert.equal(list.address(), '/w/alpha/tasks/today/Apple');
  assert.ok(list.row('alphaApple') === apple);
});

await test('the other rows stay when the person loses a workspace', async (t) => {
  const list = await openToday(t);
  await list.show('alpha', 'beta', 'gamma');
  const berry = list.row('betaBerry');
  assert.ok(berry && list.row('gammaGrape'));
  const gone: boolean[] = [];
  const watch = new MutationObserver(() => gone.push(!berry.isConnected));
  watch.observe(document.body, { childList: true, subtree: true });
  t.after(() => watch.disconnect());
  await list.show('alpha', 'beta');
  assert.ok(list.row('gammaGrape') === null);
  assert.ok(list.row('betaBerry') === berry);
  assert.ok(gone.length > 0 && !gone.includes(true));
});

await test('after a completion the next task of the list is open', async (t) => {
  const list = await openToday(t);
  await list.show('alpha', 'beta', 'gamma');
  t.mock.timers.enable({ apis: ['setTimeout'] });
  await list.step(() => list.row('betaBerry')?.click());
  assert.equal(list.address(), '/w/alpha/tasks/today/Berry?of=beta');
  await list.step(() =>
    list.row('betaBerry')?.querySelector('button')?.click(),
  );
  await list.step(list.answer);
  assert.ok(list.row('betaBerry'), 'the row stays until its motion ends');
  for (let turn = 0; turn < 40 && list.address().includes('Berry'); turn += 1)
    await list.step(() => t.mock.timers.tick(100));
  assert.equal(list.address(), '/w/alpha/tasks/today/Grape?of=gamma');
});

await test('a task of a lost workspace leaves the list during its edit', async (t) => {
  const list = await openToday(t);
  await list.show('alpha', 'beta', 'gamma');
  await list.step(() => {
    const row = list.row('gammaGrape');
    row?.focus();
    row?.dispatchEvent(
      new KeyboardEvent('keydown', { key: 'F2', bubbles: true }),
    );
  });
  assert.ok(document.getElementById('task-edit-title'));
  await list.show('alpha', 'beta');
  assert.ok(document.getElementById('task-edit-title') === null);
  assert.ok(list.row('gammaGrape') === null);
});

/** The control of the panel with these words, or its text field. */
const inPanel = (side: Element, words: string) =>
  [...side.querySelectorAll<HTMLElement>('button, a, input')].find((found) =>
    (found.getAttribute('aria-label') ?? found.textContent).startsWith(words),
  );
const linkField = (side: Element) => {
  const field = side.querySelector<HTMLInputElement>(
    '[aria-label="Edit source link"] input',
  );
  assert.ok(field);
  return field;
};
function type(field: HTMLInputElement, words: string) {
  Object.getOwnPropertyDescriptor(
    Object.getPrototypeOf(field),
    'value',
  )?.set?.call(field, words);
  field.dispatchEvent(new Event('input', { bubbles: true }));
}
const enter = (field: HTMLElement) =>
  field.dispatchEvent(
    new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }),
  );

await test('the open task keeps its forms and its changes after it leaves the list', async (t) => {
  const list = await openToday(t);
  await list.show('alpha', 'beta', 'gamma');
  await list.step(() => list.row('betaBerry')?.click());
  await list.step(() => inPanel(list.side, 'Add source link')?.click());
  const field = linkField(list.side);
  await list.step(() => type(field, 'https://one.example.com'));
  await list.step(() =>
    list.changedElsewhere('Berry', { due: { date: '2030-01-05' } }),
  );
  assert.ok(list.row('betaBerry') === null);
  assert.ok(linkField(list.side) === field);
  assert.equal(field.value, 'https://one.example.com');
  await list.step(() => enter(field));
  assert.ok(list.side.textContent.includes('one.example.com'));
  await list.step(() => inPanel(list.side, 'Edit source link')?.click());
  await list.step(() => type(linkField(list.side), 'https://two.example.com'));
  await list.step(() => enter(linkField(list.side)));
  assert.ok(list.side.textContent.includes('two.example.com'));
  assert.deepEqual(list.seenRevisions(), [5, 6]);
  await list.step(list.answer);
  assert.ok(list.side.textContent.includes('two.example.com'));
  assert.equal(list.asked('/beta/tasks/Berry'), 1);
});

await test('a later visit to a completed task shows what the server has', async (t) => {
  const list = await openToday(t);
  await list.show('alpha', 'beta', 'gamma');
  const address = '/w/alpha/tasks/today/Berry?of=beta';
  await list.step(() =>
    list.row('betaBerry')?.querySelector('button')?.click(),
  );
  await list.step(list.answer);
  await list.step(() =>
    list.changedElsewhere('Berry', { trashedAt: '2026-01-06T10:00:00.000Z' }),
  );
  await list.go(address);
  assert.ok(document.body.textContent.includes('This task is in Trash.'));
  assert.ok(!document.body.textContent.includes('This task is unavailable.'));
  assert.equal(
    document.querySelector('a[href$="/trash"]')?.getAttribute('href'),
    '/w/beta/trash',
  );
  await list.go('/w/alpha/tasks/today');
  await list.step(() => list.changedElsewhere('Berry', null));
  await list.go(address);
  assert.ok(document.body.textContent.includes('This task is unavailable.'));
  assert.ok(!list.side.textContent.includes('Berry'));
});

await test('a task of a lost workspace is unavailable, and its row goes at once', async (t) => {
  const list = await openToday(t);
  await list.show('alpha', 'beta', 'gamma');
  await list.step(() => list.row('gammaGrape')?.click());
  assert.ok(list.side.textContent.includes('Grape'));
  list.stall();
  await list.show('alpha', 'beta');
  assert.ok(list.row('betaBerry'));
  assert.ok(list.row('gammaGrape') === null);
  assert.ok(!list.side.textContent.includes('Grape'));
  assert.ok(document.body.textContent.includes('This task is unavailable.'));
  assert.equal(list.asked('/gamma/tasks/Grape'), 0);
});

await test('the server is asked again when a lost workspace comes back', async (t) => {
  const list = await openToday(t);
  await list.show('alpha', 'beta', 'gamma');
  await list.step(() => list.row('betaBerry')?.click());
  await list.step(() =>
    list.changedElsewhere('Berry', { title: 'Blackberry' }),
  );
  assert.ok(list.side.textContent.includes('Blackberry'));
  await list.show('alpha', 'gamma');
  await list.step(() => list.changedElsewhere('Berry', null));
  await list.show('alpha', 'beta', 'gamma');
  assert.equal(list.asked('/beta/tasks/Berry'), 2);
  assert.ok(document.body.textContent.includes('This task is unavailable.'));
  assert.ok(!list.side.textContent.includes('Blackberry'));
});

await test('a form that opens again keeps the workspace that the person lost', async (t) => {
  const list = await openToday(t);
  const words = openNewTask({
    workspaceId: 'gamma',
    workspaceIds: ['gamma'],
    offered: { title: '', description: '' },
    day: '',
    isFirst: true,
  });
  words.type('Water the plants', '');
  await list.show('alpha', 'beta', 'gamma');
  const press = (name: RegExp) =>
    list.step(() => {
      const found = [...document.querySelectorAll('button')].find((button) =>
        name.test(button.getAttribute('aria-label') ?? button.textContent),
      );
      assert.ok(found, String(name));
      found.click();
    });
  const workspaceOfForm = () =>
    document
      .querySelector('form button[aria-label^="Workspace"]')
      ?.getAttribute('aria-label');
  await press(/^Add task/);
  assert.equal(workspaceOfForm(), 'Workspace, gamma');
  await press(/^Add task$/);
  assert.equal(workspaceOfForm(), 'Workspace, gamma');
  await list.show('alpha:viewer', 'beta');
  assert.equal(workspaceOfForm(), undefined);
  await list.show('alpha', 'beta');
  assert.equal(workspaceOfForm(), 'Workspace, Workspace');
});

await test('a new task that waits on this device opens with no question to the server', async (t) => {
  const list = await openToday(t);
  await list.show('alpha', 'beta', 'gamma');
  await list.enqueue({
    operation: 'createTask',
    body: {
      mutationId: 'create',
      deviceId: 'device',
      id: 'Jam',
      occurrenceId: crypto.randomUUID(),
      position: 'b',
      title: 'Make jam',
      due: { date: '2030-01-05' },
      source: { url: 'https://notes.example.test/w/beta/notes/jam' },
    },
  });
  await list.go('/w/alpha/tasks/inbox/Jam?of=beta');
  assert.ok(list.side.textContent.includes('Make jam'));
  assert.ok(list.side.textContent.includes('Jam recipe'));
  assert.equal(list.asked('/beta/tasks/Jam'), 0);
  await list.step(() => list.renameNote('Food/Plum jam.md'));
  assert.ok(list.side.textContent.includes('Plum jam'));

  const release = list.holdNote();
  await list.step(() => list.renameNote('Food/Old jam.md'));
  await list.step(
    () =>
      void list.enqueue({
        operation: 'updateTask',
        taskId: 'Jam',
        body: {
          mutationId: 'link',
          deviceId: 'device',
          seenRevision: 1,
          command: {
            kind: 'edit',
            fields: {
              source: { url: 'https://notes.example.test/w/beta/notes/plum' },
            },
          },
        },
      }),
  );
  assert.ok(list.side.textContent.includes('Plums'));
  await list.step(release);
  assert.ok(list.side.textContent.includes('Plums'), 'an old read is late');
});

await test('a waiting change still shows after a read of this device that failed', async (t) => {
  const list = await openToday(t);
  await list.show('alpha', 'beta', 'gamma');
  await list.step(() => list.row('betaBerry')?.click());
  await list.step(() =>
    list.changedElsewhere('Berry', { due: { date: '2030-01-05' } }),
  );
  await list.step(() => inPanel(list.side, 'Add source link')?.click());
  await list.step(() => type(linkField(list.side), 'https://one.example.com'));
  await list.step(() => enter(linkField(list.side)));
  assert.ok(list.side.textContent.includes('one.example.com'));
  await list.step(list.breakReads);
  assert.ok(list.side.textContent.includes('one.example.com'));
});

await test('the notice of a refused change goes with its workspace', async (t) => {
  const list = await openToday(t);
  await list.show('alpha', 'beta', 'gamma');
  await list.step(() =>
    list.refuse('gamma', {
      operation: 'purgeTask',
      taskId: 'Grape',
      body: { deviceId: 'device', mutationId: 'purge', seenRevision: 1 },
    }),
  );
  const notice = 'A task change could not be saved';
  assert.ok(document.body.textContent.includes(`${notice} in gamma.`));
  list.stall();
  await list.show('alpha', 'beta');
  assert.ok(!document.body.textContent.includes(notice));
});

await test('a task that only the server has in Trash gives one message', async (t) => {
  const list = await openToday(t);
  await list.show('alpha', 'beta', 'gamma');
  list.onServer({
    ...taskOf('Plum', 'alpha'),
    trashedAt: '2026-01-06T10:00:00.000Z',
  });
  await list.go('/w/alpha/tasks/today/Plum');
  assert.ok(document.body.textContent.includes('This task is in Trash.'));
  assert.ok(!document.body.textContent.includes('This task is unavailable.'));
});
