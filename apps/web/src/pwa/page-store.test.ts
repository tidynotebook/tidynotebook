import assert from 'node:assert/strict';
import test from 'node:test';
import {
  isFirstWholeBuild,
  keepBuild,
  refusesUpdate,
  type BuildPorts,
} from './page-store.ts';

const main = '/assets/main-1.js';
const urls = [main, '/index.html', '/manifest.webmanifest'];
const pageOf = (script: string) =>
  `<link href="/manifest.webmanifest" /><script src="${script}"></script>`;

type Server = {
  readonly missing?: readonly string[];
  readonly page?: string | null;
  /** The files that a page of the network replaces. */
  readonly replaced?: readonly string[];
  /** How many files the device has space for. */
  readonly space?: number;
};

/** A device with the caches of earlier builds, by name. */
function deviceWith(held: Readonly<Record<string, readonly string[]>> = {}) {
  const answers = new Map<string, Response>();
  const stored = new Map(
    Object.entries(held).map(([name, files]) => [name, [...files]]),
  );
  const portsOf = (
    name: string,
    {
      missing = [],
      page = pageOf(main),
      replaced = [],
      space = Infinity,
    }: Server,
  ): BuildPorts => ({
    name,
    urls,
    limit: 2,
    load: async (url) => {
      const isGone = missing.includes(url) || (url === '/index.html' && !page);
      const answer = new Response(url === '/index.html' ? page : url, {
        status: isGone ? 503 : 200,
        headers: replaced.includes(url) ? { 'content-type': 'text/html' } : {},
      });
      answers.set(url, answer);
      return answer;
    },
    caches: {
      keys: async () => [...stored.keys()],
      delete: async (one) => stored.delete(one),
      open: async (one) => {
        const files = stored.get(one) ?? [];
        stored.set(one, files);
        return {
          keys: async () =>
            files.map((url) => new Request(`https://notes.example.test${url}`)),
          match: async (url) =>
            files.includes(url) ? new Response() : undefined,
          put: async (url) => {
            if ([...stored.values()].flat().length >= space)
              throw new DOMException('No space.', 'QuotaExceededError');
            files.push(url);
          },
        };
      },
    },
  });
  return {
    names: () => [...stored.keys()],
    files: (name: string) => stored.get(name),
    letGo: (url: string) => answers.get(url)?.bodyUsed,
    keep: (name: string, server: Server = {}) =>
      keepBuild(portsOf(name, server)),
    refuses: (name: string, server: Server = {}) =>
      refusesUpdate(portsOf(name, server)),
    isFirst: (name: string) => isFirstWholeBuild(portsOf(name, {})),
  };
}

const old = { 'notesapp-app-old': ['/assets/old.js', '/index.html'] };

await test('the page is the last file that the device keeps', async () => {
  const device = deviceWith();
  assert.equal(await device.keep('notesapp-app-new'), 'kept');
  const files = device.files('notesapp-app-new');
  assert.equal(files?.length, 3);
  assert.equal(files?.at(-1), '/index.html');
});

for (const [what, server] of [
  ['when a file of the build is missing', { missing: [main] }],
  ['when the page does not load', { page: null }],
  ['of a newer build', { page: pageOf('/assets/main-2.js') }],
  ['that names no file', { page: '<p>Sign in to this network.</p>' }],
] as const)
  await test(`the device keeps no page ${what}`, async () => {
    const device = deviceWith();
    assert.equal(await device.keep('notesapp-app-new', server), 'missing');
    assert.ok(!device.files('notesapp-app-new')?.includes('/index.html'));
  });

await test('an update with a missing file leaves only the earlier build', async () => {
  const device = deviceWith({
    ...old,
    'notesapp-app-part': ['/assets/part.js'],
    'notesapp-pinned-v1': ['/pinned.png'],
  });
  const server = { missing: [main] };
  assert.equal(await device.refuses('notesapp-app-new', server), true);
  assert.deepEqual(device.names(), [
    'notesapp-app-old',
    'notesapp-pinned-v1',
    'notesapp-failed-updates',
  ]);
  assert.equal(await device.refuses('notesapp-app-new'), false);
  assert.equal(device.files('notesapp-app-new')?.at(-1), '/index.html');
});

await test('a page of the network is no file of the build', async () => {
  const server = { replaced: [main] };
  const updated = deviceWith(old);
  assert.equal(await updated.refuses('notesapp-app-new', server), true);
  assert.equal(updated.files('notesapp-app-new'), undefined);
  const first = deviceWith();
  assert.equal(await first.refuses('notesapp-app-new', server), false);
  assert.deepEqual(first.files('notesapp-app-new'), ['/manifest.webmanifest']);
  assert.equal(first.letGo(main), true);
  assert.equal(await first.keep('notesapp-app-new'), 'kept');
});

await test('a first install with a missing file goes on', async () => {
  const device = deviceWith({ 'notesapp-app-part': ['/assets/part.js'] });
  const server = { missing: [main] };
  assert.equal(await device.refuses('notesapp-app-new', server), false);
  assert.deepEqual(device.files('notesapp-app-new'), ['/manifest.webmanifest']);
});

await test('an update with no space installs and leaves no part of it', async () => {
  const device = deviceWith(old);
  assert.equal(await device.refuses('notesapp-app-new', { space: 3 }), false);
  assert.deepEqual(device.names(), ['notesapp-app-old']);
  assert.equal(await device.keep('notesapp-app-new', { space: 4 }), 'full');
  assert.deepEqual(device.names(), ['notesapp-app-old']);
});

await test('the build after three failed ones installs with a missing file', async () => {
  const device = deviceWith(old);
  const server = { missing: [main] };
  for (const name of ['one', 'one', 'two', 'two', 'three', 'three'])
    assert.equal(await device.refuses(`notesapp-app-${name}`, server), true);
  assert.equal(await device.refuses('notesapp-app-four', server), false);
});

await test('only the first whole build of a device takes the open pages', async () => {
  const device = deviceWith();
  assert.equal(await device.isFirst('notesapp-app-new'), false);
  await device.keep('notesapp-app-new', { missing: [main] });
  assert.equal(await device.isFirst('notesapp-app-new'), false);
  await device.keep('notesapp-app-new');
  assert.equal(await device.isFirst('notesapp-app-new'), true);

  const updated = deviceWith(old);
  await updated.keep('notesapp-app-new');
  assert.equal(await updated.isFirst('notesapp-app-new'), false);
});

await test('an install that stopped continues at the next visit and is still the first', async () => {
  const device = deviceWith({
    'notesapp-app-part': ['/assets/part.js'],
    'notesapp-app-new': [main],
  });
  assert.equal(await device.keep('notesapp-app-new'), 'kept');
  assert.deepEqual(device.files('notesapp-app-new'), [
    main,
    '/manifest.webmanifest',
    '/index.html',
  ]);
  assert.equal(await device.isFirst('notesapp-app-new'), true);
});
