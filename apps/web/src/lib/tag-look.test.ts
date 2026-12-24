import assert from 'node:assert/strict';
import test from 'node:test';
import type { TagKnowledge } from './tag-knowledge.ts';
import { createTagLook } from './tag-look.ts';

function setUp(known: TagKnowledge) {
  const state: {
    known: TagKnowledge;
    readonly tagged: Set<string>;
    readonly looks: (readonly string[] | null)[];
    planned: (() => void) | null;
    during: () => void;
    fails: boolean;
  } = {
    known,
    tagged: new Set(),
    looks: [],
    planned: null,
    during: () => {},
    fails: false,
  };
  const start = () =>
    createTagLook({
      known: () => state.known,
      keep: (next) => {
        state.known = next;
      },
      holdsTag: async (fileIds) => {
        state.looks.push(fileIds);
        state.during();
        await Promise.resolve();
        if (state.fails) throw new Error('The store did not answer.');
        return fileIds === null
          ? state.tagged.size > 0
          : fileIds.some((fileId) => state.tagged.has(fileId));
      },
      later: (_, work) => {
        state.planned = work;
        return () => {
          state.planned = null;
        };
      },
    });
  const run = async (): Promise<void> => {
    const work = state.planned;
    state.planned = null;
    work?.();
    await new Promise((resolve) => setImmediate(resolve));
  };
  return { state, start, run };
}

await test('the first look reads every note, and the next ones what changed', async () => {
  const { state, start, run } = setUp('unknown');
  const look = start();
  await run();
  assert.equal(state.known, 'no');
  look.changed('a');
  look.changed('b');
  await run();
  assert.deepEqual(state.looks, [null, ['a', 'b']]);
  assert.equal(state.known, 'no');
  state.tagged.add('c');
  look.changed('c');
  await run();
  assert.equal(state.known, 'yes');
});

await test('a page that closes before the look loses no change', async () => {
  const { state, start, run } = setUp('no');
  const look = start();
  assert.equal(state.planned, null);
  state.tagged.add('a');
  look.changed('a');
  look.end();
  assert.equal(state.known, 'unknown');
  await run();
  assert.deepEqual(state.looks, []);
  start();
  await run();
  assert.deepEqual(state.looks, [null]);
  assert.equal(state.known, 'yes');
});

await test('a change during a look is no part of its answer', async () => {
  const { state, start, run } = setUp('unknown');
  const look = start();
  state.during = () => {
    state.during = () => {};
    state.tagged.add('late');
    look.changed('late');
  };
  await run();
  await run();
  assert.equal(state.known, 'yes');
});

await test('a look that fails keeps the question open', async () => {
  const { state, start, run } = setUp('unknown');
  state.fails = true;
  const look = start();
  await run();
  assert.equal(state.known, 'unknown');
  state.fails = false;
  look.changed('a');
  await run();
  assert.deepEqual(state.looks, [null, null]);
  assert.equal(state.known, 'no');
});
