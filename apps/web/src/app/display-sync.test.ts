import assert from 'node:assert/strict';
import test from 'node:test';
import { Window } from 'happy-dom';
import { configureClient } from '@tidynotebook/api-client';
import { showAccount } from './shown-account.ts';

const page = new Window({ url: 'https://notes.example.test/' });
for (const [name, value] of Object.entries({
  window: page,
  document: page.document,
  localStorage: page.localStorage,
}))
  Object.defineProperty(globalThis, name, { value, configurable: true });
const { unsentDisplay } = await import('./display-sync.ts');

await test('a waiting change goes only to the confirmed account of this device', async (t) => {
  const sent: unknown[] = [];
  t.mock.method(globalThis, 'fetch', async (request: Request) => {
    sent.push(await request.json());
    return Response.json({});
  });
  configureClient('https://notes.example.test', undefined);
  page.localStorage.setItem(
    'notesapp.cached-account',
    JSON.stringify({ accountId: 'a' }),
  );
  const change = JSON.stringify({ a: { textSize: 18 } });
  page.localStorage.setItem('notesapp.display-unsent', change);
  const resend = async (accountId: string, confirmed: boolean) => {
    showAccount({ accountId, confirmed, recheck: () => {} });
    unsentDisplay.resend();
    for (let turn = 0; turn < 10; turn += 1)
      await new Promise((resolve) => setImmediate(resolve));
  };
  t.after(() => showAccount(null));
  await resend('a', false);
  await resend('b', true);
  assert.equal(sent.length, 0);
  assert.equal(page.localStorage.getItem('notesapp.display-unsent'), change);
  await resend('a', true);
  assert.deepEqual(sent, [{ display: { textSize: 18 } }]);
  assert.equal(page.localStorage.getItem('notesapp.display-unsent'), '{}');
});
