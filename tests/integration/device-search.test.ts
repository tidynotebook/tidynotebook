import assert from 'node:assert/strict';
import test from 'node:test';
import { registerHooks } from 'node:module';
import type { LocalChange, LocalSearchFile } from '@notesapp/sync';
import type { DeviceNotes } from '../../apps/web/dist/shell/device-search.js';
import { workers } from './support/device-search-worker-fixture.ts';

const fixtureUrl = new URL(
  './support/device-search-worker-fixture.ts',
  import.meta.url,
).href;
registerHooks({
  resolve(specifier, context, next) {
    if (specifier.endsWith('/device-search-worker.ts?worker'))
      return { url: fixtureUrl, shortCircuit: true };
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
    readonly resolve: (files: readonly LocalSearchFile[]) => void;
    readonly reject: (error: Error) => void;
  }[] = [];
  const source: DeviceNotes = {
    key: account,
    accountId: account,
    workspaceId: 'w',
    subscribe: (_listener: (change: LocalChange) => void) => () => {},
    read: () =>
      new Promise((resolve, reject) => reads.push({ resolve, reject })),
  };
  return { source, reads };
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
