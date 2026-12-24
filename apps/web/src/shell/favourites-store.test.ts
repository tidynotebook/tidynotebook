import assert from 'node:assert/strict';
import test, { type TestContext } from 'node:test';
import {
  applyFavoriteChanges,
  favoriteKey,
  type Favorite,
  type FavoriteChange,
} from '@tidynotebook/core';
import type { HeldFavourites } from '../lib/favourites.ts';
import type { SettingsAnswer } from '../lib/member-settings.ts';
import { createFavouritesStore } from './favourites-store.ts';

const note = (fileId: string): Favorite => ({ kind: 'note', fileId });
const add = (fileId: string): FavoriteChange => ({
  type: 'add',
  item: note(fileId),
});
const settle = (): Promise<void> =>
  new Promise((resolve) => setImmediate(resolve));

type World = {
  server: readonly Favorite[];
  kept: HeldFavourites | null;
  /** The status of each refusal, or `null` while the server answers. */
  refusal: number | null;
  stores: boolean;
  loseAnswer: boolean;
  /** A change that the server refuses with its whole batch. */
  bad: string | null;
  readonly batches: Set<string>;
  readonly sent: number[];
};

/** A server and the storage of one browser, which more tabs can share. */
function world({ locks = true } = {}) {
  const state: World = {
    server: [],
    kept: null,
    refusal: null,
    stores: true,
    loseAnswer: false,
    bad: null,
    batches: new Set(),
    sent: [],
  };
  let queue = Promise.resolve();
  const refused = (status: number): SettingsAnswer<readonly Favorite[]> => ({
    kind: 'refused',
    status,
    error: null,
  });
  const tab = (turns = 1) =>
    createFavouritesStore({
      load: () => state.kept,
      keep(held) {
        if (state.stores) state.kept = held;
        return state.stores;
      },
      async read() {
        await settle();
        return state.refusal === null
          ? { kind: 'stored', settings: state.server }
          : refused(state.refusal);
      },
      async send(batchId, changes) {
        for (let turn = 0; turn < turns; turn += 1) await settle();
        if (state.refusal !== null) return refused(state.refusal);
        const { bad } = state;
        if (
          bad !== null &&
          changes.some(({ item }) => favoriteKey(item) === `note:${bad}`)
        )
          return refused(400);
        state.sent.push(changes.length);
        if (!state.batches.has(batchId))
          state.server = applyFavoriteChanges(state.server, changes);
        state.batches.add(batchId);
        for (let turn = 1; turn < turns; turn += 1) await settle();
        if (state.loseAnswer) throw new TypeError('lost');
        return { kind: 'stored', settings: state.server };
      },
      alone(work) {
        if (!locks) return work();
        queue = queue.then(work);
        return queue;
      },
    });
  return { state, tab };
}

async function quiet(): Promise<void> {
  for (let turn = 0; turn < 20; turn += 1) await settle();
}

function opened(context: TestContext) {
  context.mock.timers.enable({ apis: ['setTimeout'] });
  const { state, tab } = world();
  const store = tab();
  context.after(store.open());
  return { state, tab, store };
}

await test('a change shows at once and reaches the server', async (context) => {
  const { state, store } = opened(context);
  let calls = 0;
  store.subscribe(() => {
    calls += 1;
  });
  store.change([add('a')]);
  assert.deepEqual(store.list(), [note('a')]);
  assert.equal(calls, 1);
  await quiet();
  assert.deepEqual(state.server, [note('a')]);
  assert.deepEqual(state.kept?.items, [note('a')]);
  assert.deepEqual(state.kept.pending, []);
});

await test('a change with no connection waits and goes later', async (context) => {
  const { state, tab, store } = opened(context);
  state.refusal = 0;
  store.change([add('a')]);
  await quiet();
  assert.deepEqual(state.kept?.pending, [add('a')]);
  assert.deepEqual(tab().list(), [note('a')]);
  state.server = [note('z')];
  state.refusal = null;
  context.mock.timers.tick(30_000);
  await quiet();
  assert.deepEqual(store.list(), [note('z'), note('a')]);
  assert.deepEqual(state.kept?.pending, []);
});

await test('a request whose answer was lost runs again with the same result', async (context) => {
  const { state, store } = opened(context);
  state.loseAnswer = true;
  store.change([add('a'), add('b')]);
  await quiet();
  assert.deepEqual(state.kept?.pending.length, 2);
  state.loseAnswer = false;
  await store.sync();
  assert.deepEqual(state.server, [note('a'), note('b')]);
  assert.deepEqual(store.list(), [note('a'), note('b')]);
});

await test('a change during a request stays until a later one sends it', async (context) => {
  const { state, store } = opened(context);
  store.change([add('a')]);
  await settle();
  store.change([add('b')]);
  await quiet();
  assert.deepEqual(state.server, [note('a'), note('b')]);
  assert.deepEqual(state.kept?.pending, []);
});

await test('one request carries at most 100 changes', async (context) => {
  const { state, store } = opened(context);
  store.change(Array.from({ length: 150 }, (_, at) => add(String(at))));
  await quiet();
  assert.deepEqual(state.sent, [100, 50]);
  assert.equal(store.list().length, 150);
});

await test('changes that the server never takes do not block the next', async (context) => {
  const { state, store } = opened(context);
  await quiet();
  state.refusal = 400;
  store.change([add('bad')]);
  await quiet();
  assert.deepEqual(store.list(), []);
  state.refusal = null;
  store.change([add('a')]);
  await quiet();
  assert.deepEqual(state.server, [note('a')]);
});

await test('one bad change takes no other change with it', async (context) => {
  const { state, store } = opened(context);
  await quiet();
  state.bad = 'bad';
  store.change([add('a'), add('b'), add('bad'), add('c'), add('d')]);
  for (let turn = 0; turn < 5; turn += 1) await quiet();
  assert.deepEqual(state.server, [note('a'), note('b'), note('c'), note('d')]);
  assert.deepEqual(store.list(), state.server);
  assert.deepEqual(state.kept?.pending, []);
});

await test('two tabs with no lock lose no change', async (context) => {
  context.mock.timers.enable({ apis: ['setTimeout'] });
  for (let first = 1; first <= 4; first += 1)
    for (let second = 1; second <= 8; second += 1)
      for (let wait = 1; wait <= 8; wait += 1) {
        const { state, tab } = world({ locks: false });
        const one = tab(first);
        const other = tab(second);
        const close = [one.open(), other.open()];
        await quiet();
        one.change([add('a')]);
        void other.sync();
        for (let turn = 0; turn < wait; turn += 1) await settle();
        other.change([add('b')]);
        await quiet();
        await quiet();
        const place = `${String(first)} ${String(second)} ${String(wait)}`;
        assert.deepEqual(state.server, [note('a'), note('b')], place);
        assert.deepEqual(state.kept?.pending, [], place);
        assert.deepEqual(state.kept.items, state.server, place);
        for (const end of close) end();
      }
});

await test('two tabs lose no change of each other', async (context) => {
  const { state, tab, store } = opened(context);
  const other = tab();
  context.after(other.open());
  store.change([add('a')]);
  other.change([add('b')]);
  await quiet();
  assert.deepEqual(state.server, [note('a'), note('b')]);
  store.reload();
  assert.deepEqual(store.list(), [note('a'), note('b')]);
});

await test('favourites work in a browser that stores nothing', async (context) => {
  const { state, store } = opened(context);
  state.stores = false;
  store.change([add('a')]);
  store.change([add('b')]);
  assert.deepEqual(store.list(), [note('a'), note('b')]);
  await quiet();
  assert.deepEqual(state.server, [note('a'), note('b')]);
  assert.deepEqual(store.list(), [note('a'), note('b')]);
});
