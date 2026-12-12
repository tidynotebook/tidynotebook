import assert from 'node:assert/strict';
import test from 'node:test';
import { registerHooks } from 'node:module';
import type { LocalChange, LocalSearchFile } from '@tidynotebook/sync';
import type { DeviceNotes } from '../../apps/web/dist/shell/device-search.js';
import { caches } from './support/device-search-local-fixture.ts';
import { workers } from './support/device-search-worker-fixture.ts';

const fixtureUrl = new URL(
  './support/device-search-worker-fixture.ts',
  import.meta.url,
).href;
const localFixtureUrl = new URL(
  './support/device-search-local-fixture.ts',
  import.meta.url,
).href;
registerHooks({
  resolve(specifier, context, next) {
    if (specifier.endsWith('/device-search-worker.ts?worker'))
      return { url: fixtureUrl, shortCircuit: true };
    if (
      specifier === './device-search-local.js' &&
      context.parentURL?.endsWith('/shell/device-search.js') === true
    )
      return { url: localFixtureUrl, shortCircuit: true };
    return next(specifier, context);
  },
});
const search = await import('../../apps/web/dist/shell/device-search.js');

const note = (fileId: string, text: string): LocalSearchFile => ({
  fileId,
  path: `${fileId}.md`,
  revisionId: 'r1',
  text,
});

/** Notes whose reads wait until the test settles them, one at a time. */
function notesOf(account: string) {
  const reads: {
    readonly fileIds: readonly string[] | undefined;
    readonly resolve: (files: readonly LocalSearchFile[]) => void;
    readonly reject: (error: Error) => void;
  }[] = [];
  const listeners = new Set<(change: LocalChange) => void>();
  const source: DeviceNotes = {
    key: account,
    accountId: account,
    workspaceId: 'w',
    subscribe: (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    read: (fileIds) =>
      new Promise((resolve, reject) =>
        reads.push({ fileIds, resolve, reject }),
      ),
  };
  /** Commits a change of the device to the store. */
  const change = (fileId: string): void => {
    for (const listener of listeners)
      listener({ accountId: account, workspaceId: 'w', fileId, kind: 'draft' });
  };
  return { source, reads, change };
}

const settle = () => new Promise((resolve) => setTimeout(resolve, 0));

await test('a close during a read keeps the notes of that read out of every worker', async () => {
  search.closeDeviceSearch();
  workers.length = 0;
  const old = notesOf('old');
  const preparing = search.prepareDeviceSearch(old.source);
  await settle();
  // A sign out while the notes of the old account are on their way.
  search.closeDeviceSearch();
  old.reads[0]?.resolve([note('secret', 'old account text')]);
  await preparing;
  assert.equal(workers.length, 0);

  // A switch of account closes the search, and the next account reads
  // while the read of the old account is still on its way.
  const late = notesOf('late');
  const next = notesOf('next');
  const first = search.prepareDeviceSearch(late.source);
  await settle();
  search.closeDeviceSearch();
  const second = search.prepareDeviceSearch(next.source);
  await settle();
  next.reads[0]?.resolve([note('mine', 'next account text')]);
  await second;
  late.reads[0]?.resolve([note('secret', 'old account text')]);
  await first;
  assert.deepEqual(
    workers.map((worker) => [worker.terminated, worker.messages]),
    [
      [
        false,
        [
          {
            type: 'sync',
            reset: true,
            upserts: [note('mine', 'next account text')],
            removes: [],
          },
        ],
      ],
    ],
  );
  search.closeDeviceSearch();
});

await test('a prepare queued before a close does not run after it', async () => {
  search.closeDeviceSearch();
  workers.length = 0;
  const notes = notesOf('closed');
  const first = search.prepareDeviceSearch(notes.source);
  await settle();
  // A reopen queues a second prepare behind the read of the first.
  const queued = search.prepareDeviceSearch(notes.source);
  search.closeDeviceSearch();
  notes.reads[0]?.resolve([note('secret', 'closed account text')]);
  await first;
  await queued;
  assert.equal(notes.reads.length, 1);
  assert.equal(workers.length, 0);
});

await test('a query during the first prepare waits for its notes', async () => {
  search.closeDeviceSearch();
  workers.length = 0;
  const notes = notesOf('one');
  void search.prepareDeviceSearch(notes.source);
  // The first key comes while the prepare reads the notes.
  await settle();
  const answer = search.searchDevice('cobalt', new AbortController().signal);
  await settle();
  notes.reads[0]?.resolve([note('a', 'A cobalt compass.')]);
  await settle();
  const [worker] = workers;
  assert.equal(workers.length, 1);
  assert.deepEqual(
    worker?.messages.map((message) => message.type),
    ['sync', 'query'],
  );
  const query = worker?.messages[1];
  worker?.onmessage?.({
    data: {
      type: 'hits',
      id: query?.type === 'query' ? query.id : -1,
      hits: [],
      complete: true,
    },
  });
  assert.deepEqual(await answer, { hits: [], complete: true });
  // The page answered from the worker and read the notes once.
  assert.equal(notes.reads.length, 1);
  search.closeDeviceSearch();
});

await test('a query after a failed first read searches on the page, not in an empty worker', async () => {
  search.closeDeviceSearch();
  workers.length = 0;
  const notes = notesOf('one');
  const preparing = search.prepareDeviceSearch(notes.source);
  await settle();
  notes.reads[0]?.reject(new Error('The store is busy.'));
  await assert.rejects(preparing);
  const answer = search.searchDevice('cobalt', new AbortController().signal);
  await settle();
  notes.reads[1]?.resolve([note('a', 'A cobalt compass.')]);
  const { hits, complete } = await answer;
  assert.equal(workers.length, 0);
  assert.equal(complete, true);
  assert.deepEqual(
    hits.map((hit) => hit.fileId),
    ['a'],
  );
  search.closeDeviceSearch();
});

/** A device search with a worker that holds the notes of `account`. */
async function started(account: string) {
  search.closeDeviceSearch();
  workers.length = 0;
  const notes = notesOf(account);
  const preparing = search.prepareDeviceSearch(notes.source);
  await settle();
  notes.reads[0]?.resolve([note('a', 'A cobalt compass.')]);
  await preparing;
  const [worker] = workers;
  if (worker === undefined) throw new Error('The prepare started no worker.');
  const reply = (id: number): void =>
    worker.onmessage?.({
      data: { type: 'hits', id, hits: [], complete: true },
    });
  const queries = () =>
    worker.messages.flatMap((message) =>
      message.type === 'query' ? [message] : [],
    );
  return { notes, worker, reply, queries };
}

await test('the worker takes one query at a time and only the latest key that waits', async () => {
  const { reply, queries } = await started('one');
  const first = search.searchDevice('c', new AbortController().signal);
  await settle();
  const second = assert.rejects(
    search.searchDevice('co', new AbortController().signal),
  );
  await settle();
  const third = search.searchDevice('cob', new AbortController().signal);
  await settle();
  assert.deepEqual(
    queries().map((query) => query.query),
    ['c'],
  );
  reply(queries()[0]?.id ?? -1);
  assert.deepEqual(await first, { hits: [], complete: true });
  // The third key replaced the second before it reached the worker.
  await second;
  await settle();
  assert.deepEqual(
    queries().map((query) => query.query),
    ['c', 'cob'],
  );
  reply(queries()[1]?.id ?? -1);
  assert.deepEqual(await third, { hits: [], complete: true });
  search.closeDeviceSearch();
});

await test('a change while a caller listens reaches the worker and makes answers stale', async () => {
  const { notes, worker } = await started('one');
  let stale = 0;
  const stop = search.onDeviceSearchStale(() => {
    stale += 1;
  });
  notes.change('a');
  notes.change('a');
  await new Promise((resolve) => setTimeout(resolve, 150));
  // One read for the burst, of the changed note alone.
  assert.deepEqual(
    notes.reads.map((read) => read.fileIds),
    [undefined, ['a']],
  );
  notes.reads[1]?.resolve([note('a', 'A zebra compass.')]);
  await settle();
  assert.deepEqual(worker.messages.at(-1), {
    type: 'sync',
    reset: false,
    upserts: [note('a', 'A zebra compass.')],
    removes: [],
  });
  assert.equal(stale, 1);
  stop();
  search.closeDeviceSearch();
});

await test('with no caller a change waits for the next prepare', async () => {
  const { notes } = await started('one');
  notes.change('a');
  await new Promise((resolve) => setTimeout(resolve, 150));
  assert.equal(notes.reads.length, 1);
  search.closeDeviceSearch();
});

await test('a refresh of a workspace that another prepare replaced does not take it back', async () => {
  const { notes: first } = await started('first');
  const stop = search.onDeviceSearchStale(() => {});
  // An edit in the first workspace starts a refresh, whose read is slow.
  first.change('a');
  await new Promise((resolve) => setTimeout(resolve, 150));
  assert.equal(first.reads.length, 2);
  // The palette opens the second workspace behind that read, and a second
  // edit in the first workspace queues one more refresh behind both.
  const second = notesOf('second');
  const switching = search.prepareDeviceSearch(second.source);
  first.change('a');
  await new Promise((resolve) => setTimeout(resolve, 150));
  first.reads[1]?.resolve([note('a', 'A zebra compass.')]);
  await settle();
  second.reads[0]?.resolve([note('b', 'B second workspace.')]);
  await switching;
  await new Promise((resolve) => setTimeout(resolve, 150));
  assert.equal(first.reads.length, 2);
  const live = workers.filter((worker) => !worker.terminated);
  assert.equal(live.length, 1);
  assert.deepEqual(live[0]?.messages, [
    {
      type: 'sync',
      reset: true,
      upserts: [note('b', 'B second workspace.')],
      removes: [],
    },
  ]);
  stop();
  search.closeDeviceSearch();
});

// This test turns the worker off for the rest of the module, so it runs last.
await test('the page search with no worker drops its cache at sign out', async () => {
  const { notes, worker } = await started('first');
  worker.onerror?.();
  const query = async (reads: typeof notes.reads, at: number) => {
    const answer = search.searchDevice('cobalt', new AbortController().signal);
    await settle();
    reads[at]?.resolve([note('a', 'A cobalt compass.')]);
    return answer;
  };
  caches.length = 0;
  assert.deepEqual(
    (await query(notes.reads, 1)).hits.map((hit) => hit.fileId),
    ['a'],
  );
  await query(notes.reads, 2);
  assert.equal(caches.length, 1);
  // A sign out, then the same account signs in again: the page search starts
  // with a new cache and not the one of the closed search.
  search.closeDeviceSearch();
  const again = notesOf('first');
  await search.prepareDeviceSearch(again.source);
  await query(again.reads, 0);
  assert.equal(caches.length, 2);
  search.closeDeviceSearch();
});
