/** The installed worker, with its browser replaced. */
import assert from 'node:assert/strict';
import test from 'node:test';

const origin = 'https://notes.example.test';
const main = '/assets/main-AbCdEfGh.js';
const build = 'notesapp-app-new';

type FakeEvent = {
  readonly request?: { url: string; method: string; mode: string };
  readonly waitUntil: (task: Promise<unknown>) => void;
  readonly respondWith: (answer: Promise<unknown>) => void;
};

const listeners = new Map<string, (event: FakeEvent) => void>();
const device = { caches: new Map<string, Set<string>>(), claims: 0 };
const addressOf = (request: unknown): string =>
  request instanceof Request
    ? request.url.slice(origin.length)
    : String(request);
const scope = {
  location: { origin },
  registration: {},
  clients: {
    claim: async () => {
      device.claims += 1;
    },
  },
  caches: {
    keys: async () => [...device.caches.keys()],
    delete: async (name: string) => device.caches.delete(name),
    open: async (name: string) => ({
      keys: async () => [],
      match: async (url: unknown) =>
        device.caches.get(name)?.has(addressOf(url)) === true
          ? new Response()
          : undefined,
      put: async (url: unknown) => {
        device.caches.get(name)?.add(addressOf(url));
      },
    }),
  },
  addEventListener: (type: string, listener: (event: FakeEvent) => void) => {
    listeners.set(type, listener);
  },
};
for (const [name, value] of Object.entries({
  self: scope,
  __TIDYNOTEBOOK_PRECACHE__: [main, '/index.html'],
  __TIDYNOTEBOOK_APP_CACHE__: build,
}))
  Object.defineProperty(globalThis, name, { value, configurable: true });
await import('./service-worker.ts');

/** Starts the worker on a device with these files, by cache. */
async function activateOn(held: Readonly<Record<string, readonly string[]>>) {
  device.caches = new Map(
    Object.entries(held).map(([name, files]) => [name, new Set(files)]),
  );
  device.claims = 0;
  const tasks: Promise<unknown>[] = [];
  listeners.get('activate')?.({
    waitUntil: (task) => tasks.push(task),
    respondWith: () => {},
  });
  await Promise.all(tasks);
  return { claims: device.claims, caches: [...device.caches.keys()] };
}

/** Whether the worker gives an answer of its own. */
function answers(path: string, method = 'GET'): boolean {
  let answered = false;
  listeners.get('fetch')?.({
    request: { url: `${origin}${path}`, method, mode: 'cors' },
    waitUntil: () => {},
    respondWith: (answer) => {
      answered = true;
      answer.catch(() => undefined);
    },
  });
  return answered;
}

await test('the first whole install takes the open pages', async () => {
  const { claims } = await activateOn({ [build]: [main, '/index.html'] });
  assert.equal(claims, 1);
});

await test('an update and a part of a build take no page', async () => {
  const update = await activateOn({
    [build]: [main, '/index.html'],
    'notesapp-app-old': ['/index.html'],
  });
  assert.deepEqual(update, { claims: 0, caches: [build] });
  const part = await activateOn({ [build]: [main] });
  assert.equal(part.claims, 0);
});

await test('a page that the worker took keeps its own way to the server', () => {
  assert.ok(answers(main));
  assert.equal(answers('/assets/main-OtherOne.js'), false);
  for (const path of [
    '/api/sync/stream',
    '/api/workspaces/one/files?sort=path',
    '/api/attachments/one',
    '/api/auth/sign-out',
  ]) {
    assert.equal(answers(path), false, path);
    assert.equal(answers(path, 'POST'), false, path);
  }
});

await test('a page of the network is not stored as a file of the build', async (t) => {
  await activateOn({ [build]: ['/index.html'] });
  let type = 'text/html; charset=utf-8';
  t.mock.method(
    globalThis,
    'fetch',
    async () => new Response('', { headers: { 'content-type': type } }),
  );
  const load = async () => {
    let answer: Promise<unknown> | undefined;
    listeners.get('fetch')?.({
      request: new Request(`${origin}${main}`),
      waitUntil: () => {},
      respondWith: (one) => {
        answer = one;
      },
    });
    await answer;
    return device.caches.get(build)?.has(main);
  };
  assert.equal(await load(), false);
  type = 'text/javascript';
  assert.equal(await load(), true);
});
