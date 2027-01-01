/** What the engine does when the generated client gets no answer it can read. */
import assert from 'node:assert/strict';
import test, { type TestContext } from 'node:test';
import { configureClient } from '@tidynotebook/api-client';
import { FakeStore } from '../test-data/fake-store.ts';
import { createSyncEngine } from './engine.ts';
import type { QueueEntry } from './local-port.ts';
import type { SyncContext, SyncNotice } from './queue.ts';
import {
  createTaskSender,
  pushTaskQueue,
  type TaskQueueEntry,
} from './task-queue.ts';

const accountId = 'account-1';
const workspaceId = 'workspace-1';
const origin = 'https://notes.test';

const entry: QueueEntry = {
  accountId,
  input: {
    workspaceId,
    mutationId: 'mutation-1',
    deviceId: 'device-test',
    expectedHeads: { 'file-1': null },
    revisions: [
      {
        id: 'revision-1',
        fileId: 'file-1',
        parents: [],
        path: 'Plan.md',
        deleted: false,
        content: {
          kind: 'markdown',
          document: {
            work: { kind: 'update', update: new TextEncoder().encode('Words') },
            epoch: 1,
            observed: new Uint8Array(),
          },
        },
        clientTime: '2026-12-26T10:00:00.000Z',
        message: null,
        restoredFrom: null,
      },
    ],
  },
  state: 'pending',
  digest: null,
  errorCode: null,
};

const page = () =>
  new Response('<!doctype html><title>Welcome to the hotel</title>', {
    headers: { 'content-type': 'text/html' },
  });

/** The answer ends in the middle, and the browser reports no error for it. */
async function half(answer: Response): Promise<Response> {
  const text = await answer.text();
  return new Response(text.slice(0, text.length / 2), {
    headers: { 'content-type': 'application/json' },
  });
}

/**
 * A server that gives a repeated mutation its first answer. `between` can
 * change what the network brings of an answer.
 */
function serve(
  t: TestContext,
  between: (request: Request, answer: Response) => Promise<Response> | Response,
) {
  configureClient(origin, undefined);
  const versions = new Map<string, unknown>();
  const writes: string[] = [];
  const seen: string[] = [];
  t.mock.method(globalThis, 'fetch', async (request: Request) => {
    const path = request.url;
    seen.push(path);
    if (request.method !== 'POST') {
      const read = path.endsWith('/account')
        ? { accountId }
        : path.endsWith('/protocol')
          ? { versions: [1, 2, 3] }
          : { changes: [], nextCursor: '1' };
      return between(request, Response.json(read));
    }
    const text = await request.text();
    writes.push(text);
    const mutationId = /"mutationId":"([^"]+)"/.exec(text)?.[1] ?? '';
    if (!versions.has(mutationId))
      versions.set(
        mutationId,
        path.endsWith('/tasks')
          ? { id: 'task', revision: 1, title: 'Buy milk' }
          : {
              mutationId,
              revisionIds: ['revision-1'],
              revisions: [],
              superseded: [],
              cursor: '1',
            },
      );
    return between(request, Response.json(versions.get(mutationId)));
  });
  return { versions, writes, seen };
}

/** Runs the engine of one queued save until the queue is empty. */
async function runUntilSent(
  t: TestContext,
  onRest: (rests: readonly number[]) => void = () => {},
) {
  const store = new FakeStore();
  store.cursors.set(`${accountId}/${workspaceId}`, '1');
  store.enqueue(entry);
  const rests: number[] = [];
  const notices: SyncNotice[] = [];
  const run = new AbortController();
  t.after(() => run.abort());
  await createSyncEngine(store, accountId, workspaceId, {
    ownerId: 'owner',
    leaseTtlMs: 1_000_000_000,
    random: () => 0,
    announce: (notice) => notices.push(notice),
    sleep: async (ms, signal) => {
      signal.throwIfAborted();
      if (ms > 60_000) return new Promise(() => {});
      rests.push(ms);
      if (store.entries.size === 0 || rests.length > 200) run.abort();
      onRest(rests);
      await new Promise((resolve) => setImmediate(resolve));
      signal.throwIfAborted();
    },
  }).run(run.signal);
  return { store, rests, kinds: new Set(notices.map(({ kind }) => kind)) };
}

await test('a save whose answer ends in the middle goes again as the same save', async (t) => {
  let cuts = 0;
  const server = serve(t, (request, answer) =>
    request.method === 'POST' && (cuts += 1) === 1 ? half(answer) : answer,
  );
  const { store, rests } = await runUntilSent(t);
  assert.equal(store.entries.size, 0);
  assert.equal(server.writes.length, 2);
  assert.equal(server.writes[1], server.writes[0]);
  assert.equal(server.versions.size, 1);
  assert.equal(rests[0], 500);
});

await test('a network with a page of its own keeps the save, slows down, and the queue goes on alone', async (t) => {
  let isHotel = true;
  const server = serve(t, (_request, answer) => (isHotel ? page() : answer));
  let asked = 0;
  const { store, rests, kinds } = await runUntilSent(t, (now) => {
    if (now.length !== 20) return;
    asked = server.seen.length;
    isHotel = false;
  });
  assert.equal(server.versions.size, 1);
  assert.equal(server.writes.length, 1);
  assert.equal(store.entries.size, 0);
  assert.equal(kinds.has('paused') || kinds.has('access-lost'), false);
  const away = rests.slice(0, 20);
  assert.equal(Math.max(...away), 15_000);
  const seconds = away.reduce((sum, ms) => sum + ms, 0) / 1000;
  assert.ok(asked / seconds < 0.6, `${asked} requests in ${seconds} s`);
});

await test('a task whose answer ends in the middle goes again as the same change', async (t) => {
  let cuts = 0;
  const server = serve(t, (_request, answer) =>
    (cuts += 1) === 1 ? half(answer) : answer,
  );
  let queue: readonly TaskQueueEntry[] = [
    {
      sequence: 1,
      mutationId: 'mutation-2',
      digest: 'digest',
      command: {
        operation: 'createTask',
        body: {
          id: 'task',
          deviceId: 'device',
          mutationId: 'mutation-2',
          occurrenceId: 'occurrence',
          title: 'Buy milk',
          position: 'a',
        },
      },
      refusal: null,
      conflicts: [],
    },
  ];
  const settled: unknown[] = [];
  const unexpected = () => Promise.reject(new Error('Unexpected call'));
  const context: SyncContext = {
    signal: new AbortController().signal,
    random: () => 0,
    id: () => 'id',
    sleep: () => Promise.resolve(),
    announce: () => {},
  };
  const outcome = await pushTaskQueue(
    {
      list: () => Promise.resolve(queue),
      release: unexpected,
      noteFailedTry: unexpected,
      settle: (_account, _workspace, _entry, answer) => {
        settled.push(answer);
        queue = [];
        return Promise.resolve();
      },
    },
    accountId,
    workspaceId,
    createTaskSender(workspaceId, () => ({})),
    context,
    unexpected,
  );
  assert.equal(outcome, 'done');
  assert.deepEqual(settled, [...server.versions.values()]);
  assert.equal(server.writes.length, 2);
  assert.equal(server.writes[1], server.writes[0]);
});
