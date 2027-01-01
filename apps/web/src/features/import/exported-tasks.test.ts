import assert from 'node:assert/strict';
import test from 'node:test';
import { configureClient } from '@tidynotebook/api-client';
import { importedTaskId } from '@tidynotebook/core';
import { showAccount } from '../../app/shown-account.ts';
import {
  newTaskId,
  readExportedTasks,
  tasksLeftLine,
} from './exported-tasks.ts';
import { taskSender, tasksSentence } from './send-tasks.ts';
import { readSource } from './sources.ts';

const id = (last: number) =>
  `10000000-0000-4000-8000-${String(last).padStart(12, '0')}`;
const from = id(900);
const to = id(901);
const [me, other] = [id(800), id(801)];
const occurrenceId = id(700);

const showConfirmed = (accountId: string) =>
  showAccount({ accountId, confirmed: true, recheck: () => undefined });
showConfirmed(me);

const task = (last: number, fields: object = {}) => ({
  id: id(last),
  workspaceId: from,
  occurrenceId,
  revision: 4,
  position: `p${String(last)}`,
  title: `To-do ${String(last)}`,
  description: '',
  due: null,
  priority: 4,
  assigneeId: me,
  repeat: null,
  reminders: [],
  source: null,
  state: 'open',
  trashedAt: null,
  fieldRevisions: {},
  ...fields,
});

const withoutId = (reminder: object) =>
  Object.fromEntries(
    Object.entries(reminder).filter(([name]) => name !== 'id'),
  );

const read = (...tasks: readonly unknown[]) => {
  const found = readExportedTasks(JSON.stringify({ tasks, completions: [] }));
  assert.ok(found !== null);
  return found;
};

await test('an open to-do keeps its date, repeat, reminders and link', () => {
  const repeat = {
    pattern: { frequency: 'monthly', on: { ordinal: 'last', weekday: 5 } },
    anchor: '2026-12-25',
    interval: 2,
  };
  const absolute = {
    kind: 'absolute',
    date: '2026-12-24',
    time: '08:00',
    occurrenceId,
    spent: false,
  };
  const [found, ...rest] = read(
    task(1, {
      description: 'Bring **bags**',
      due: { date: '2026-12-25', time: '09:30' },
      priority: 1,
      repeat,
      reminders: [
        { id: id(1), kind: 'automatic' },
        { id: id(2), kind: 'relative', minutes: 30 },
        { id: id(3), ...absolute },
        { id: id(4), ...absolute, spent: true },
        { id: id(5), ...absolute, occurrenceId: id(701) },
      ],
      source: { url: 'https://a.example/b', key: 'k', clientId: id(6) },
    }),
  ).open;
  assert.ok(found !== undefined);
  assert.deepEqual(rest, []);
  assert.notEqual(found.occurrenceId, occurrenceId);
  assert.deepEqual(
    { ...found, reminders: found.reminders?.map(withoutId) },
    {
      id: id(1),
      workspaceId: from,
      occurrenceId: found.occurrenceId,
      position: 'p1',
      title: 'To-do 1',
      description: 'Bring **bags**',
      due: { date: '2026-12-25', time: '09:30' },
      priority: 1,
      assigneeId: me,
      repeat,
      reminders: [
        { kind: 'automatic' },
        { kind: 'relative', minutes: 30 },
        { ...absolute, occurrenceId: found.occurrenceId },
      ],
      source: { url: 'https://a.example/b' },
    },
  );
});

await test('the preview counts the to-dos that stay out', () => {
  const found = read(
    task(1),
    task(1),
    task(2, { state: 'completed' }),
    task(3, { trashedAt: '2026-12-01T00:00:00Z' }),
    task(4, { title: 'two\nlines' }),
    task(5, { due: { date: '2026-02-30' } }),
    task(6, { repeat: { pattern: { frequency: 'hourly' } } }),
    'text',
  );
  assert.deepEqual(
    [found.open.length, found.finished, found.trashed, found.unread],
    [1, 1, 1, 4],
  );
  assert.equal(
    tasksLeftLine(found, 1),
    'Tasks that stay out: 1 task in the workspace already or in its Trash, 1 finished, 1 from Trash and 4 that the app cannot read.',
  );
  assert.equal(tasksLeftLine(read(task(1)), 0), '');
  for (const text of ['', '[]', '{"tasks":{}}'])
    assert.equal(readExportedTasks(text), null);
});

await test('the to-dos come in the order in which they were made', () => {
  const { open } = read(
    task(1, { createdAt: '2026-12-02T10:00:00+05:30' }),
    task(2, { createdAt: '2026-12-02T05:00:00Z' }),
    task(3, { createdAt: '2026-12-01T00:00:00Z' }),
  );
  assert.deepEqual(
    open.map(({ title }) => title),
    ['To-do 3', 'To-do 1', 'To-do 2'],
  );
});

await test('the to-dos leave the files, and a damaged list stays out', async () => {
  const file = (path: string, text: string) =>
    Object.assign(new File([text], path.split('/').at(-1) ?? ''), {
      webkitRelativePath: path,
    });
  const good = await readSource({
    files: [
      file('Notes/a.md', 'a'),
      file(
        'Notes/.tidynotebook/tasks.json',
        JSON.stringify({ tasks: [task(1)], completions: [] }),
      ),
    ],
  });
  assert.deepEqual(
    good.files.map(({ path }) => path),
    ['Notes/a.md'],
  );
  assert.equal(good.tasks?.open.length, 1);
  const bad = await readSource({
    files: [file('Notes/.tidynotebook/tasks.json', '{')],
  });
  assert.equal(bad.tasks, undefined);
  assert.equal(bad.files[0]?.refused, 'tasks');
});

await test('a to-do keeps its identity in its own workspace only', () => {
  const [found] = read(task(1)).open;
  assert.ok(found !== undefined);
  assert.equal(newTaskId(found, from), id(1));
  assert.equal(newTaskId(found, to), importedTaskId(to, id(1)));
});

await test('the to-dos go in groups, and a second try sends the same', async (t) => {
  configureClient('https://notes.invalid', undefined);
  const bodies: string[] = [];
  let lost = 1;
  t.mock.method(globalThis, 'fetch', async (request: Request) => {
    const asked = /\/tasks\/([^/]+)$/.exec(request.url)?.[1];
    if (request.method === 'GET' && asked !== undefined)
      return asked === importedTaskId(to, id(6))
        ? Response.json({ id: asked })
        : Response.json({}, { status: 404 });
    if (request.method === 'GET')
      return Response.json({
        members: [me, id(802)].map((accountId) => ({ accountId })),
        nextAfterAccountId: null,
      });
    const body = await request.text();
    bodies.push(body);
    if (bodies.length === 2 && lost-- > 0) throw new TypeError('offline');
    const titles = Array.from(
      body.matchAll(/"title":"([^"]+)"/g),
      ([, title]) => title,
    );
    return Response.json({
      results: titles.map((title) =>
        /^To-do [367]$/.test(title ?? '')
          ? { result: { kind: 'refused', reason: 'invalid' } }
          : title === 'To-do 4'
            ? { error: 'invalid_request' }
            : { result: { kind: 'applied', task: {}, conflicts: [] } },
      ),
    });
  });
  const { open } = read(
    ...Array.from({ length: 25 }, (_, at) =>
      task(at, at === 5 ? { assigneeId: other } : {}),
    ),
  );
  const sender = taskSender({
    tasks: open,
    held: new Set([importedTaskId(to, id(3))]),
    workspaceId: to,
    accountId: me,
    deviceId: 'device',
    pause: () => Promise.resolve(),
  });
  const progress: number[] = [];
  const stopper = new AbortController();
  await sender.send((done) => progress.push(done), stopper.signal);
  assert.deepEqual(progress, [0, 20]);
  assert.equal(bodies.length, 3);
  assert.equal(bodies[1], bodies[2]);
  assert.ok(!bodies.join('').includes(other));
  assert.ok(!bodies.join('').includes(from));
  assert.equal(
    tasksSentence(sender.report(), sender.total),
    'Added 21 tasks. 2 tasks were in the workspace already. 1 task has no person now, because the person is not in this workspace. The server did not take 2 tasks.',
  );
});

await test('a stop ends after the group that runs now', async (t) => {
  configureClient('https://notes.invalid', undefined);
  const stopper = new AbortController();
  let groups = 0;
  t.mock.method(globalThis, 'fetch', (request: Request) => {
    if (request.method === 'GET')
      return Promise.resolve(
        Response.json({
          members: [{ accountId: me }],
          nextAfterAccountId: null,
        }),
      );
    groups += 1;
    stopper.abort();
    const result = { kind: 'applied', task: {}, conflicts: [] };
    return Promise.resolve(
      Response.json({
        results: Array.from({ length: 20 }, () => ({ result })),
      }),
    );
  });
  const { open } = read(...Array.from({ length: 50 }, (_, at) => task(at)));
  const sender = taskSender({
    tasks: open,
    held: new Set(),
    workspaceId: to,
    accountId: me,
    deviceId: 'device',
  });
  await sender.send(() => undefined, stopper.signal);
  assert.equal(groups, 1);
  assert.equal(
    tasksSentence(sender.report(), sender.total),
    'Added 20 tasks. 30 tasks did not come in.',
  );
});

await test('an import stops before its next request when the account leaves the page', async (t) => {
  configureClient('https://notes.invalid', undefined);
  t.after(() => showConfirmed(me));
  let groups = 0;
  t.mock.method(globalThis, 'fetch', (request: Request) => {
    if (request.method === 'GET')
      return Promise.resolve(
        Response.json({
          members: [{ accountId: me }],
          nextAfterAccountId: null,
        }),
      );
    groups += 1;
    showConfirmed(other);
    return Promise.reject(new TypeError('offline'));
  });
  const sender = taskSender({
    tasks: read(...Array.from({ length: 50 }, (_, at) => task(at))).open,
    held: new Set(),
    workspaceId: to,
    accountId: me,
    deviceId: 'device',
    pause: () => Promise.resolve(),
  });
  await assert.rejects(
    sender.send(() => undefined, new AbortController().signal),
  );
  assert.equal(groups, 1);
});
