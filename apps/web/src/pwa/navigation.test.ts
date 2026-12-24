import assert from 'node:assert/strict';
import test, { type TestContext } from 'node:test';
import { servePage } from './navigation.ts';

/** One start whose server answers when the test says so. */
function start(t: TestContext, cached: string | null = 'device') {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const server = Promise.withResolvers<Response>();
  let opens = 0;
  let shown: string | null = null;
  const answer = servePage(server.promise, {
    cachedPage: async () =>
      cached === null ? undefined : new Response(cached),
    opened: () => {
      opens += 1;
    },
  }).then(async (response) => {
    shown = await response.text();
  });
  const settle = () => new Promise((resolve) => setImmediate(resolve));
  return {
    server,
    answer,
    opens: () => opens,
    shownAfter: async (ms: number) => {
      t.mock.timers.tick(ms);
      await settle();
      return shown;
    },
  };
}

await test('a start waits two seconds for the server and then opens the page of the device', async (t) => {
  const page = start(t);
  assert.equal(await page.shownAfter(1_999), null);
  assert.equal(await page.shownAfter(1), 'device');
  assert.equal(page.opens(), 0);
});

await test('a start with nothing on the device waits for the server', async (t) => {
  const page = start(t, null);
  assert.equal(await page.shownAfter(60_000), null);
  page.server.resolve(new Response('server'));
  assert.equal(await page.shownAfter(0), 'server');
  assert.equal(page.opens(), 1);
});

await test('the page of the server opens when it arrives in time', async (t) => {
  const page = start(t);
  page.server.resolve(new Response('server'));
  assert.equal(await page.shownAfter(0), 'server');
  assert.equal(page.opens(), 1);
});

await test('a server that fails opens the page of the device', async (t) => {
  const page = start(t);
  page.server.resolve(new Response('failed', { status: 502 }));
  assert.equal(await page.shownAfter(0), 'device');
  assert.equal(page.opens(), 0);
});
