import assert from 'node:assert/strict';
import { test } from 'node:test';
import { endWords, shareSearchWait, startWords } from './search-state.ts';

/** Takes each of the four places, and gives them back at the end. */
async function withNoPlace(work: () => Promise<void>): Promise<void> {
  const places = await Promise.all(
    Array.from({ length: 4 }, () => startWords(false)),
  );
  assert.deepEqual(places, [true, true, true, true]);
  try {
    await work();
  } finally {
    for (const _ of places) endWords();
  }
}

/** The time that a search waits for a place that it does not get. */
async function waitOf(): Promise<number> {
  const startedAt = performance.now();
  assert.equal(await startWords(true), false);
  return performance.now() - startedAt;
}

await test('the searches of one account search wait one time together', () =>
  withNoPlace(async () => {
    await shareSearchWait(async () => {
      assert.ok((await waitOf()) > 400);
      for (let workspace = 1; workspace < 10; workspace += 1)
        assert.ok((await waitOf()) < 100);
    });
    assert.ok((await waitOf()) > 400);
  }));

await test('a place that comes in time leaves the rest of the shared wait', () =>
  withNoPlace(async () => {
    await shareSearchWait(async () => {
      setTimeout(endWords, 200);
      assert.equal(await startWords(true), true);
      const rest = await waitOf();
      assert.ok(rest > 200 && rest < 400, String(rest));
    });
  }));
