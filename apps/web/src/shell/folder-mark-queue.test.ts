import assert from 'node:assert/strict';
import test, { type TestContext } from 'node:test';
import type { ReadOnlyFolder } from '@tidynotebook/api-client';
import { isInsideFolder } from '../lib/folder-selection.ts';
import type { FolderMove } from '../lib/read-only-folders.ts';
import { createFolderMarkQueue } from './folder-mark-queue.ts';
import { noFolderMoves, parseFolderMoves } from './folder-moves-kept.ts';

const settle = async (): Promise<void> => {
  for (let turn = 0; turn < 20; turn += 1)
    await new Promise((resolve) => setImmediate(resolve));
};

type World = {
  marks: readonly ReadOnlyFolder[];
  /** The status of each refusal, `0` for no answer, or `null` for none. */
  refusal: number | null;
  /** The server takes the next move, and its answer does not arrive. */
  loseAnswer: boolean;
  /** The server refuses to add a mark. */
  full: boolean;
  uploaded: boolean;
  /** The folders that this device shows. */
  folders: readonly string[];
  /** The person signs out while the server answers. */
  signsOut: boolean;
  /** Each request that sets or moves a mark. */
  sent: string[];
  stored: string | null;
  requests: number;
  failed: string | null;
};

/** A server with marks and the storage of one browser. */
function world(...marked: string[]) {
  const state: World = {
    marks: marked.map((path) => ({ path, movedFrom: null })),
    refusal: null,
    loseAnswer: false,
    full: false,
    uploaded: true,
    folders: marked,
    signsOut: false,
    sent: [],
    stored: null,
    requests: 0,
    failed: null,
  };
  const refused = (status: number) => ({
    kind: 'refused' as const,
    status,
    error: null,
  });
  const answer = () => {
    state.requests += 1;
    return state.refusal === null
      ? { kind: 'stored' as const, settings: state.marks }
      : refused(state.refusal);
  };
  const load = () => parseFolderMoves(state.stored);
  const open = () =>
    createFolderMarkQueue({
      load,
      keep: (kept) => {
        state.stored = JSON.stringify(kept);
      },
      uploaded: () => Promise.resolve(state.uploaded),
      read: () => Promise.resolve(answer()),
      holds: (folder) =>
        state.folders.some((path) => isInsideFolder(path, folder)),
      mark(path, movedFrom) {
        state.sent.push(movedFrom === null ? path : `${movedFrom} > ${path}`);
        if (state.refusal !== null) return Promise.resolve(answer());
        if (state.full) {
          state.requests += 1;
          return Promise.resolve(refused(409));
        }
        if (
          movedFrom === null ||
          state.marks.some((mark) => mark.path === movedFrom)
        )
          state.marks = [
            ...state.marks.filter(
              (mark) => mark.path !== movedFrom && mark.path !== path,
            ),
            { path, movedFrom: null },
          ];
        const taken = answer();
        if (state.signsOut) state.stored = null;
        if (!state.loseAnswer) return Promise.resolve(taken);
        state.loseAnswer = false;
        return Promise.resolve(refused(0));
      },
      alone: (work) => work(),
      showFailed(failed: FolderMove | null) {
        state.failed = failed?.to ?? null;
      },
    });
  let queue = open();
  return {
    state,
    get queue() {
      return queue;
    },
    async rename(from: string, to: string): Promise<void> {
      const kept = load();
      state.folders = [
        ...state.folders.map((path) =>
          isInsideFolder(path, from) ? to + path.slice(from.length) : path,
        ),
        to,
      ];
      state.stored = JSON.stringify({
        ...kept,
        moves: [...kept.moves, { from, to }],
      });
      queue.start();
      await settle();
    },
    async restart(): Promise<void> {
      queue.close();
      queue = open();
      queue.start();
      await settle();
    },
    async online(): Promise<void> {
      queue.start();
      await settle();
    },
    marks: () => state.marks.map(({ path }) => path).sort(),
    isDone: () => assert.deepEqual(load(), noFolderMoves),
  };
}

/** The timers of a test, which only `after` moves. */
function clock(t: TestContext) {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  return {
    after: async (ms: number): Promise<void> => {
      t.mock.timers.tick(ms);
      await settle();
    },
  };
}

await test('a folder that got its old name back keeps its mark', async (t) => {
  clock(t);
  const w = world('Empty');
  w.state.refusal = 0;
  await w.rename('Empty', 'Wrong name');
  await w.rename('Wrong name', 'Empty');
  w.state.refusal = null;
  await w.online();
  assert.deepEqual(w.marks(), ['Empty']);
  w.isDone();
});

await test('a failed request does not change the order of two renames', async (t) => {
  clock(t);
  const w = world('Empty');
  w.state.loseAnswer = true;
  await w.rename('Empty', 'Wrong name');
  assert.deepEqual(w.marks(), ['Wrong name']);
  w.state.refusal = 503;
  await w.rename('Wrong name', 'Empty');
  w.state.refusal = null;
  await w.online();
  assert.deepEqual(w.marks(), ['Empty']);
  w.isDone();
});

await test('two renames without a connection take the mark to the last name', async (t) => {
  clock(t);
  const w = world('A');
  w.state.refusal = 0;
  await w.rename('A', 'B');
  await w.rename('B', 'C');
  w.state.refusal = null;
  await w.online();
  assert.deepEqual(w.marks(), ['C']);
  w.isDone();
});

await test('a rename back before the upload and a later one keep the mark below', async (t) => {
  clock(t);
  const w = world('A/e');
  w.state.uploaded = false;
  await w.rename('A', 'B');
  await w.rename('B', 'A');
  assert.deepEqual(w.marks(), ['A/e', 'B/e']);
  w.state.uploaded = true;
  w.queue.notesUploaded();
  await settle();
  assert.deepEqual(w.marks(), ['A/e']);
  await w.rename('A', 'C');
  assert.deepEqual(w.marks(), ['C/e']);
  w.isDone();
});

await test('a closed app continues at the next start', async (t) => {
  clock(t);
  const w = world('A', 'A/e');
  w.state.refusal = 0;
  await w.rename('A', 'B');
  w.state.refusal = null;
  await w.restart();
  assert.deepEqual(w.marks(), ['B', 'B/e']);
  w.isDone();
});

await test('a server without marks and a person who cannot set them end the queue', async (t) => {
  const { after } = clock(t);
  for (const status of [403, 404]) {
    const w = world('A');
    w.state.refusal = status;
    await w.rename('A', 'B');
    await after(60 * 60_000);
    assert.equal(w.state.requests, 1);
    w.isDone();
  }
});

await test('each new try waits longer, and at most fifteen minutes', async (t) => {
  const { after } = clock(t);
  const w = world('A');
  w.state.refusal = 500;
  await w.rename('A', 'B');
  for (const seconds of [30, 60, 120, 240, 480, 900, 900]) {
    const before = w.state.requests;
    // The notes of other folders reach the server all the time.
    w.queue.notesUploaded();
    await after(seconds * 1000 - 1);
    assert.equal(w.state.requests, before);
    await after(1);
    assert.equal(w.state.requests, before + 1);
  }
  w.state.refusal = null;
  await after(900_000);
  assert.deepEqual(w.marks(), ['B']);
});

await test('a mark that the server refuses waits for the person', async (t) => {
  const { after } = clock(t);
  const w = world('A', 'D');
  w.state.full = true;
  await w.rename('A', 'B');
  assert.equal(w.state.failed, 'B');
  const { requests } = w.state;
  await after(60 * 60_000);
  await w.rename('D', 'E');
  assert.equal(w.state.requests, requests);
  w.queue.retry();
  await settle();
  assert.equal(w.state.failed, 'B');
  w.state.full = false;
  w.queue.skip();
  await settle();
  assert.equal(w.state.failed, null);
  assert.deepEqual(w.marks(), ['A', 'E']);
  w.isDone();
});

await test('a refused mark that is already at the new name needs no message', async (t) => {
  clock(t);
  const w = world('A');
  w.state.full = true;
  w.state.marks = [...w.state.marks, { path: 'B', movedFrom: 'A' }];
  await w.rename('A', 'B');
  assert.equal(w.state.failed, null);
  w.isDone();
});

await test('a new name has its mark before the upload ends', async (t) => {
  clock(t);
  const w = world('Empty', 'Large');
  w.state.uploaded = false;
  await w.rename('Large', 'Huge');
  await w.rename('Empty', 'Later');
  assert.deepEqual(w.marks(), ['Empty', 'Huge', 'Large', 'Later']);
  assert.deepEqual(w.state.sent, ['Huge', 'Later']);
  w.state.uploaded = true;
  w.queue.notesUploaded();
  await settle();
  assert.deepEqual(w.marks(), ['Huge', 'Later']);
  w.isDone();
});

await test('a refused early mark does not stop the move', async (t) => {
  clock(t);
  const w = world('A');
  w.state.uploaded = false;
  w.state.full = true;
  await w.rename('A', 'B');
  assert.equal(w.state.failed, null);
  w.state.full = false;
  w.state.uploaded = true;
  w.queue.notesUploaded();
  await settle();
  assert.deepEqual(w.marks(), ['B']);
  w.isDone();
});

await test('an upload that ends without the early marks starts the move', async (t) => {
  clock(t);
  const w = world('A');
  w.state.uploaded = false;
  w.state.refusal = 0;
  await w.rename('A', 'B');
  w.state.refusal = null;
  w.state.uploaded = true;
  w.queue.notesUploaded();
  await settle();
  assert.deepEqual(w.marks(), ['B']);
  w.isDone();
});

await test('a new folder with the old name keeps the mark that it shows', async (t) => {
  clock(t);
  const w = world('A');
  w.state.uploaded = false;
  await w.rename('A', 'B');
  w.state.folders = ['A', 'B'];
  w.state.uploaded = true;
  w.queue.notesUploaded();
  await settle();
  assert.deepEqual(w.marks(), ['A', 'B']);
  w.isDone();
});

await test('a new folder that had the old name for some time gets a mark', async (t) => {
  clock(t);
  for (const refusal of [null, 503]) {
    const w = world('A');
    w.state.uploaded = refusal !== null;
    w.state.refusal = refusal;
    await w.rename('A', 'B');
    if (refusal !== null)
      w.state.stored = JSON.stringify({
        moves: [],
        marks: [{ from: 'A', to: 'B' }],
      });
    w.state.folders = ['A', 'B'];
    await w.rename('A', 'C');
    w.state.refusal = null;
    w.state.uploaded = true;
    await w.online();
    assert.deepEqual(w.marks(), ['B', 'C']);
    w.isDone();
  }
});

await test('a mark that another device moved first gives a message', async (t) => {
  clock(t);
  const w = world('Empty');
  w.state.refusal = 503;
  await w.rename('Empty', 'C');
  // This device has its plan, and the other one takes the mark to B.
  w.state.stored = JSON.stringify({
    moves: [],
    marks: [{ from: 'Empty', to: 'C' }],
  });
  w.state.marks = [{ path: 'B', movedFrom: null }];
  w.state.refusal = null;
  await w.online();
  assert.equal(w.state.failed, 'C');
  w.queue.retry();
  await settle();
  assert.equal(w.state.failed, null);
  assert.deepEqual(w.marks(), ['B', 'C']);
  w.isDone();
});

await test('a sign-out during a request ends the queue', async (t) => {
  const { after } = clock(t);
  for (const uploaded of [true, false]) {
    const w = world('A', 'D');
    w.state.uploaded = uploaded;
    w.state.signsOut = true;
    await w.rename('A', 'B');
    const { requests } = w.state;
    await after(60 * 60_000);
    assert.equal(w.state.failed, null);
    assert.equal(w.state.requests, requests);
    w.isDone();
  }
});

await test('a kept copy of another shape holds no move', () => {
  for (const source of [null, '', 'no', '[]', '{"moves":[1,{"from":"A"}]}'])
    assert.deepEqual(parseFolderMoves(source), noFolderMoves);
});
