import assert from 'node:assert/strict';
import test from 'node:test';
import { IDBFactory, IDBKeyRange } from 'fake-indexeddb';
import type { QueuedTaskCommand } from '@tidynotebook/sync';
import { openLocalStore } from '../index.ts';

const open = () =>
  openLocalStore('https://notes.example.test', {
    indexedDB: new IDBFactory(),
    IDBKeyRange,
  });

const rename = (index: number, title = `Task ${index}`): QueuedTaskCommand => ({
  operation: 'updateTask',
  taskId: `task-${index}`,
  body: {
    mutationId: `mutation-${index}`,
    deviceId: 'device',
    seenRevision: 1,
    command: { kind: 'edit', fields: { title } },
  },
});

await test('the commands of one moment keep their order and give one notice', async () => {
  const store = await open();
  const seen: number[] = [];
  store.subscribe(({ kind }) => {
    if (kind === 'queue') seen.push(seen.length);
  });
  const many = Array.from({ length: 30 }, (_, index) =>
    store.tasks.enqueue('me', 'workspace', rename(index)),
  );
  const later = Promise.resolve().then(() =>
    store.tasks.enqueue('me', 'workspace', rename(30)),
  );
  await many[0];
  assert.equal(seen.length, 1);
  await Promise.all([...many, later]);
  assert.equal(seen.length, 2);
  const queue = await store.tasks.list('me', 'workspace');
  assert.deepEqual(
    queue.map(({ mutationId }) => mutationId),
    Array.from({ length: 31 }, (_, index) => `mutation-${index}`),
  );
});

await test('a command that cannot be saved does not take the others with it', async () => {
  const store = await open();
  await store.tasks.enqueue('me', 'workspace', rename(1));
  const results = await Promise.allSettled([
    store.tasks.enqueue('me', 'workspace', rename(0)),
    store.tasks.enqueue('me', 'workspace', rename(1, 'Other words')),
    store.tasks.enqueue('me', 'second', rename(2)),
  ]);
  assert.deepEqual(
    results.map(({ status }) => status),
    ['fulfilled', 'rejected', 'fulfilled'],
  );
  const ids = async (workspaceId: string) =>
    (await store.tasks.list('me', workspaceId)).map(
      ({ mutationId }) => mutationId,
    );
  assert.deepEqual(await ids('workspace'), ['mutation-1', 'mutation-0']);
  assert.deepEqual(await ids('second'), ['mutation-2']);
});

await test('a listener that throws stops no command, now or later', async () => {
  const store = await open();
  let notices = 0;
  store.subscribe(({ kind }) => {
    if (kind !== 'queue') return;
    notices += 1;
    if (notices === 1) throw new Error('The listener failed.');
  });
  await Promise.all([
    store.tasks.enqueue('me', 'workspace', rename(0)),
    store.tasks.enqueue('me', 'workspace', rename(1)),
  ]);
  await store.tasks.enqueue('me', 'workspace', rename(2));
  assert.equal(notices, 2);
  assert.equal((await store.tasks.list('me', 'workspace')).length, 3);
});
