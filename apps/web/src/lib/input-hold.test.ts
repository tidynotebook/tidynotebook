import assert from 'node:assert/strict';
import test from 'node:test';
import { checkStaleAfterMs } from './freshness.ts';
import { createInputHold, holdAfterMs, noteHold } from './input-hold.ts';

const start = Date.parse('2026-12-24T10:00:00.000Z');
const day = holdAfterMs;

/** A hold with a false clock, over a store whose answer the test changes. */
function openHold() {
  const clock = { now: start };
  let limit: { readonly at: number; readonly run: () => void } | null = null;
  const hold = createInputHold({
    now: () => clock.now,
    defer: (run, ms) => {
      const mine = { at: clock.now + ms, run };
      limit = mine;
      return () => {
        if (limit === mine) limit = null;
      };
    },
  });
  const held: boolean[] = [];
  hold.subscribe(() => held.push(hold.since() !== null));
  const store: { currentAt: string | null } = { currentAt: null };
  return {
    hold,
    held,
    store,
    isHeld: () => hold.since() !== null,
    readAt: (ms: number) => {
      store.currentAt = new Date(ms).toISOString();
    },
    open: () => {
      hold.open(() => Promise.resolve(store.currentAt));
    },
    answered: () => new Promise((resolve) => setImmediate(resolve)),
    pass: (ms: number) => {
      clock.now += ms;
      if (limit !== null && limit.at <= clock.now) {
        const { run } = limit;
        limit = null;
        run();
      }
    },
  };
}

await test('an open waits for the store, and a copy of today then takes input', async () => {
  const { isHeld, readAt, open, answered, held } = openHold();
  readAt(start - day);
  open();
  assert.equal(isHeld(), true);
  await answered();
  assert.equal(isHeld(), false);
  assert.deepEqual(held, [true, false]);
});

await test('a copy of more than a day takes no input until the server is read', async () => {
  const { hold, isHeld, readAt, open, answered, pass } = openHold();
  readAt(start - day - 1);
  open();
  await answered();
  assert.equal(isHeld(), true);
  pass(2000);
  readAt(start - 1);
  await hold.read();
  assert.equal(isHeld(), true, 'a read from before the check proves nothing');
  readAt(start + 1000);
  await hold.read();
  assert.equal(isHeld(), false);
});

await test('a new device takes no input until its first sign-in is read', async () => {
  const { hold, isHeld, readAt, open, answered, pass } = openHold();
  open();
  await answered();
  assert.equal(isHeld(), true);
  pass(3000);
  readAt(start + 2000);
  await hold.read();
  assert.equal(isHeld(), false);
});

await test('a check without an end holds the input for a limited time', async () => {
  const { hold, isHeld, open, answered, pass } = openHold();
  open();
  await answered();
  pass(checkStaleAfterMs - 1);
  assert.equal(isHeld(), true);
  pass(1);
  assert.equal(isHeld(), false);
  await hold.read();
  assert.equal(isHeld(), false);
});

await test('an open editor never stops its input later in the check', async () => {
  const { hold, store, readAt, open, answered, pass, held } = openHold();
  readAt(start - 1000);
  open();
  await answered();
  held.length = 0;
  store.currentAt = null;
  for (let turn = 0; turn < 5; turn += 1) {
    pass(1000);
    hold.checkable(turn % 2 === 0);
    await hold.read();
  }
  assert.deepEqual(held, []);
});

await test('a check that cannot run holds nothing, also when it can run later', async () => {
  const { hold, isHeld, open, answered } = openHold();
  hold.checkable(false);
  open();
  await answered();
  assert.equal(isHeld(), false);
  hold.checkable(true);
  await hold.read();
  assert.equal(isHeld(), false);
  hold.restart();
  assert.equal(isHeld(), true);
  hold.checkable(false);
  assert.equal(isHeld(), false);
});

await test('a return after two days of sleep holds the input at once', async () => {
  const { hold, isHeld, readAt, open, answered, pass } = openHold();
  readAt(start - 1000);
  open();
  await answered();
  pass(2 * day);
  hold.restart();
  assert.equal(isHeld(), true);
  await answered();
  assert.equal(isHeld(), true);
  readAt(start + 2 * day + 1000);
  await hold.read();
  assert.equal(isHeld(), false);
});

await test('a return on the same day stops no input for a moment', async () => {
  const { hold, readAt, open, answered, pass, held } = openHold();
  readAt(start - 1000);
  open();
  await answered();
  held.length = 0;
  pass(day / 2);
  hold.restart();
  await answered();
  assert.deepEqual(held, []);
});

await test('a return takes the newer read of another tab from the store', async () => {
  const { hold, isHeld, readAt, open, answered, pass } = openHold();
  readAt(start - 1000);
  open();
  await answered();
  pass(2 * day);
  readAt(start + 2 * day - 60_000);
  hold.restart();
  await answered();
  assert.equal(isHeld(), false);
});

await test('the answer for a copy that closed says nothing about the next one', async () => {
  const { hold, isHeld, answered } = openHold();
  let answer = (_currentAt: string | null): void => {};
  hold.open(
    () =>
      new Promise((resolve) => {
        answer = resolve;
      }),
  );
  hold.close();
  assert.equal(isHeld(), false);
  hold.open(() => Promise.resolve(null));
  answer(new Date(start).toISOString());
  await answered();
  assert.equal(isHeld(), true);
});

await test('a workspace does not take the time of the one before it', async () => {
  const { hold, isHeld, readAt, open, answered } = openHold();
  readAt(start - 1000);
  open();
  await answered();
  hold.close();
  hold.open(() => Promise.resolve(null));
  assert.equal(isHeld(), true);
  await answered();
  assert.equal(isHeld(), true);
});

await test('a store that does not answer holds the input to the limit', async () => {
  const { hold, isHeld, answered, pass } = openHold();
  hold.open(() => Promise.reject(new Error('no database')));
  await answered();
  assert.equal(isHeld(), true);
  pass(checkStaleAfterMs);
  assert.equal(isHeld(), false);
});

await test('a note that the server does not have takes input during a hold', async () => {
  const { hold, open, pass } = openHold();
  open();
  let sent = false;
  const isHeld = noteHold(hold, () => sent, null);
  assert.equal(isHeld(), false);
  sent = true;
  assert.equal(isHeld(), false, 'the send of the note changes nothing');
  pass(1000);
  hold.restart();
  assert.equal(isHeld(), true);
});

await test('a note that was made during a hold takes input after its send', () => {
  const { hold, open } = openHold();
  open();
  const sent = () => true;
  assert.equal(noteHold(hold, sent, start)(), false);
  assert.equal(noteHold(hold, sent, start - 1)(), true);
  assert.equal(noteHold(hold, sent, null)(), true);
});
