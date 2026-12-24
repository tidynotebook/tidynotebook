import assert from 'node:assert/strict';
import test from 'node:test';
import type { DisplayChange } from './display-settings.ts';
import { createUnsentDisplay } from './unsent-display.ts';

/** A device whose requests answer when the test says so. */
function device(afterChanges = (run: () => void): void => run()) {
  const sent: DisplayChange[] = [];
  const answers: ((arrived: boolean) => void)[] = [];
  const page: {
    kept: string | null;
    account: string | null;
    confirmed: string | null;
    returns: (() => void)[];
  } = { kept: null, account: 'a', confirmed: null, returns: [] };
  const start = () =>
    createUnsentDisplay({
      read: () => page.kept,
      write(source) {
        page.kept = source;
        return true;
      },
      signedIn: () => page.account,
      isConfirmed: (accountId) =>
        page.confirmed === null || page.confirmed === accountId,
      send(change) {
        sent.push(change);
        return new Promise((resolve) => answers.push(resolve));
      },
      afterChanges,
      onReturn(listener) {
        page.returns.push(listener);
        return () => {
          page.returns = page.returns.filter((other) => other !== listener);
        };
      },
    });
  const answer = async (arrived: boolean): Promise<void> => {
    answers.shift()?.(arrived);
    await new Promise(setImmediate);
  };
  return { sent, page, start, answer };
}

await test('the changes between two requests go together', async () => {
  const { sent, page, start, answer } = device();
  const unsent = start();
  unsent.add('a', { textSize: 17 });
  unsent.add('a', { textSize: 18 });
  unsent.add('a', { accent: 'blue' });
  assert.deepEqual(sent, [{ textSize: 17 }]);
  await answer(true);
  assert.deepEqual(sent[1], { textSize: 18, accent: 'blue' });
  await answer(true);
  assert.equal(sent.length, 2);
  assert.equal(page.kept, '{}');
});

await test('a change that waits does not go to the next account', async () => {
  const { sent, page, start, answer } = device();
  const unsent = start();
  unsent.add('a', { textSize: 17 });
  unsent.add('a', { textSize: 18 });
  page.account = 'b';
  unsent.add('b', { writingFont: 'serif' });
  assert.deepEqual(sent, [{ textSize: 17 }, { writingFont: 'serif' }]);
  await answer(false);
  await answer(true);
  assert.equal(sent.length, 2);
  page.account = 'a';
  unsent.resend();
  assert.deepEqual(sent[2], { textSize: 18 });
});

await test('nothing goes until the server confirmed the account', async () => {
  const { sent, page, start, answer } = device();
  page.kept = JSON.stringify({ a: { textSize: 18 } });
  page.confirmed = 'b';
  const unsent = start();
  unsent.resend();
  unsent.add('a', { accent: 'blue' });
  assert.deepEqual(sent, []);
  assert.equal(unsent.failed('a', ['accent']), true);
  page.confirmed = 'a';
  unsent.resend();
  assert.deepEqual(sent, [{ textSize: 18, accent: 'blue' }]);
  await answer(true);
  assert.equal(unsent.failed('a', ['accent']), false);
  assert.equal(page.kept, '{}');
});

await test('a change that failed goes when the page returns', async () => {
  const { sent, page, start, answer } = device();
  const unsent = start();
  unsent.add('a', { textSize: 18 });
  await answer(false);
  assert.equal(unsent.failed('a', ['textSize']), true);
  assert.equal(unsent.failed('a', ['accent']), false);
  assert.equal(page.returns.length, 1);
  page.returns[0]?.();
  assert.deepEqual(sent[1], { textSize: 18 });
  await answer(true);
  assert.equal(unsent.failed('a', ['textSize']), false);
  assert.equal(page.returns.length, 0);
});

await test('a change that failed goes after the next start', async () => {
  const { sent, page, start, answer } = device();
  start().add('a', { textSize: 18 });
  await answer(false);
  start().resend();
  assert.deepEqual(sent[1], { textSize: 18 });
  await answer(true);
  assert.equal(page.kept, '{}');
});

await test('a kept value that is no choice is not sent', () => {
  const { sent, page, start } = device();
  page.kept = '{"a":{"textSize":900,"lineWidth":"wide"}}';
  start().resend();
  assert.deepEqual(sent, [{ lineWidth: 'wide' }]);
  page.kept = 'no json';
  start().resend();
  assert.equal(sent.length, 1);
});

await test('a drag through many values sends one request', async () => {
  const runs: (() => void)[] = [];
  const { sent, page, start, answer } = device((run) => runs.push(run));
  const settle = (): void => runs.at(-1)?.();
  const unsent = start();
  for (const accent of ['#111111', '#222222', '#333333'])
    unsent.add('a', { accent });
  assert.equal(sent.length, 0);
  assert.equal(page.kept, '{"a":{"accent":"#333333"}}');
  settle();
  assert.deepEqual(sent, [{ accent: '#333333' }]);
  unsent.add('a', { accent: '#444444' });
  await answer(true);
  assert.equal(sent.length, 1);
  settle();
  assert.deepEqual(sent[1], { accent: '#444444' });
  await answer(true);
  assert.equal(page.kept, '{}');
});
