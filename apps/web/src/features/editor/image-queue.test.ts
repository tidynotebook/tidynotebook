import assert from 'node:assert/strict';
import test from 'node:test';
import type { ImageCaches } from '../../lib/kept-images.ts';
import type { ImageLocks } from './image-keeper.ts';
import { createImageQueue, type ImageQueuePorts } from './image-queue.ts';
import type { ImageNote, ImageSource } from './image-jobs.ts';

const note = (fileId: string): ImageNote => ({
  accountId: 'me',
  workspaceId: 'area',
  fileId,
  name: `Name of ${fileId}`,
});
const file = (name: string): File =>
  new File([name], name, { type: 'image/png' });
const at = (...bytes: number[]) => ({
  place: Uint8Array.from(bytes),
  replaces: 0,
});

const origin = 'https://notes.example';

function memoryCaches(isFull = false): ImageCaches {
  const stores = new Map<string, Map<string, Response>>();
  const pathOf = (request: RequestInfo | URL): string =>
    request instanceof Request ? request.url : origin + String(request);
  return {
    has: (name) => Promise.resolve(stores.has(name)),
    delete: (name) => Promise.resolve(stores.delete(name)),
    open: (name) => {
      const entries = stores.get(name) ?? new Map<string, Response>();
      stores.set(name, entries);
      return Promise.resolve({
        keys: () =>
          Promise.resolve([...entries.keys()].map((url) => new Request(url))),
        match: (request) =>
          Promise.resolve(entries.get(pathOf(request))?.clone()),
        put: (request, response) => {
          if (isFull) return Promise.reject(new Error('No space.'));
          entries.set(pathOf(request), response);
          return Promise.resolve();
        },
        delete: (request) => Promise.resolve(entries.delete(pathOf(request))),
      });
    },
  };
}

/** The locks of a browser where every other page ended. */
const noLock: ImageLocks = {
  request: (name, _options, run) => run({ name, mode: 'exclusive' }),
};

/** A queue whose uploads wait for `release`, and what it did. */
function page(
  ports: Partial<ImageQueuePorts> = {},
  does: Partial<ImageSource> = {},
) {
  const log: string[] = [];
  const guarded: boolean[] = [];
  const waits = new Map<string, PromiseWithResolvers<void>>();
  const waitOf = (name: string): PromiseWithResolvers<void> => {
    const wait = waits.get(name) ?? Promise.withResolvers<void>();
    waits.set(name, wait);
    return wait;
  };
  const source: ImageSource = {
    upload: async (_note, { name }) => {
      log.push(`upload ${name}`);
      await waitOf(name).promise;
      return name.startsWith('bad')
        ? { problem: 'Not valid.', canRetry: false }
        : { name, path: `attachments/${name}`, revisionId: `r-${name}` };
    },
    write: ({ fileId }, { name }, place) => {
      log.push(`store ${name} in ${fileId} at ${String(place)}`);
      return Promise.resolve({ place: Uint8Array.from([99]) });
    },
    ...does,
  };
  const queue = createImageQueue({
    caches: () => null,
    locks: () => null,
    guard: {
      set: (blocked) => void guarded.push(blocked),
      open: () => {},
      close: () => {},
    },
    ...ports,
  });
  return {
    queue,
    source,
    log,
    guarded: () => guarded.at(-1),
    release: (name: string) => waitOf(name).resolve(),
    names: () =>
      queue.state().images.map(({ fileName, state }) => `${fileName} ${state}`),
    ids: () => queue.state().images.map(({ id }) => id),
    open: (fileId: string) =>
      queue.open(note(fileId), {
        insert: ({ name }, { place }) => {
          log.push(`edit ${name} in ${fileId} at ${String(place)}`);
          return Promise.resolve({ place: Uint8Array.from([50]) });
        },
      }),
  };
}

await test('an image goes into its open note', async () => {
  const { queue, source, log, release, open, guarded, names } = page();
  open('one');
  queue.add(source, note('one'), [file('a.png')], at(7));
  assert.equal(guarded(), true);
  assert.deepEqual(names(), ['a.png waiting']);
  release('a.png');
  await queue.settled();
  assert.deepEqual(log, ['upload a.png', 'edit a.png in one at 7']);
  assert.deepEqual(names(), []);
  assert.equal(guarded(), false);
  assert.equal(queue.state().recent.get('attachments/a.png'), 'r-a.png');
});

await test('an image goes into its note after the person left it', async () => {
  const { queue, source, log, release, open } = page();
  const close = open('one');
  queue.add(source, note('one'), [file('a.png')], at(7));
  close();
  open('two');
  release('a.png');
  await queue.settled();
  assert.deepEqual(log, ['upload a.png', 'store a.png in one at 7']);
});

await test('an editor that closes under the image leaves it to the store', async () => {
  const { queue, source, log, release } = page();
  queue.open(note('one'), { insert: () => Promise.resolve(null) });
  queue.add(source, note('one'), [file('a.png')], at(7));
  release('a.png');
  await queue.settled();
  assert.equal(log.at(-1), 'store a.png in one at 7');
});

await test('images of one place keep their order, and another place stays', async () => {
  const { queue, source, log, release, open } = page();
  open('one');
  queue.add(source, note('one'), [file('a.png'), file('b.png')], at(7));
  queue.add(source, note('one'), [file('c.png')], at(7));
  queue.add(source, note('one'), [file('d.png')], at(8));
  for (const name of ['d.png', 'c.png', 'b.png', 'a.png']) release(name);
  await queue.settled();
  assert.deepEqual(
    log.filter((line) => line.startsWith('edit')),
    [
      'edit a.png in one at 7',
      'edit b.png in one at 50',
      'edit c.png in one at 50',
      'edit d.png in one at 8',
    ],
  );
});

await test('a slow note does not stop the images of another one', async () => {
  const { queue, source, log, release, open, names } = page();
  open('two');
  queue.add(source, note('one'), [file('slow.png')], at(1));
  queue.add(source, note('two'), [file('b.png')], at(2));
  release('b.png');
  while (names().length > 1) await new Promise(setImmediate);
  assert.equal(log.at(-1), 'edit b.png in two at 2');
  release('slow.png');
  await queue.settled();
});

await test('a failed image stays with its message, and the next one goes in', async () => {
  const { queue, source, log, release, open, names, ids, guarded } = page();
  open('one');
  const files = [file('bad.png'), file('a.png')];
  queue.add(source, note('one'), files, at(7));
  for (const { name } of files) release(name);
  await queue.settled();
  assert.deepEqual(names(), ['bad.png failed']);
  assert.equal(guarded(), false);
  assert.equal(queue.waitsFor('me'), false);
  queue.retry(ids());
  await queue.settled();
  assert.deepEqual(log, [
    'upload bad.png',
    'upload a.png',
    'edit a.png in one at 7',
  ]);
  await queue.remove(ids());
  assert.deepEqual(names(), []);
});

await test('an image that failed goes in before a later one of the same place', async () => {
  let refuses = true;
  const { queue, source, log, release, open, ids } = page(
    {},
    {
      upload: (_note, { name }) =>
        Promise.resolve(
          name === 'a.png' && refuses
            ? { problem: 'Busy.', canRetry: true }
            : { name, path: name, revisionId: name },
        ),
    },
  );
  open('one');
  release('a.png');
  const place = { ...at(7), replaces: 3 };
  queue.add(source, note('one'), [file('a.png'), file('b.png')], place);
  await queue.settled();
  refuses = false;
  queue.retry(ids());
  await queue.settled();
  assert.deepEqual(log, ['edit b.png in one at 7', 'edit a.png in one at 7']);
});

await test('a note that refuses the image gets it later with no second upload', async () => {
  let trash = true;
  const { queue, source, log, release, names, ids } = page(
    {},
    {
      write: (_note, { name }) => {
        if (trash)
          return Promise.resolve({ problem: 'In Trash.', canRetry: true });
        log.push(`store ${name}`);
        return Promise.resolve({ place: null });
      },
    },
  );
  queue.add(source, note('one'), [file('a.png')], at(7));
  release('a.png');
  await queue.settled();
  assert.deepEqual(names(), ['a.png failed']);
  assert.equal(queue.waitsFor('me'), true);
  assert.equal(queue.waitsFor('other'), false);
  trash = false;
  queue.retry(ids());
  await queue.settled();
  assert.deepEqual(log, ['upload a.png', 'store a.png']);
  assert.deepEqual(names(), []);
});

await test('a request that stops can be tried again', async () => {
  const { queue, source, names } = page(
    {},
    {
      upload: () => Promise.reject(new Error('lost')),
    },
  );
  queue.add(source, note('one'), [file('a.png')], at(7));
  await queue.settled();
  assert.deepEqual(names(), ['a.png failed']);
  assert.equal(queue.state().images[0]?.canRetry, true);
});

await test('the next start shows an image that the page left, one time', async () => {
  const caches = memoryCaches();
  const storage = {
    caches: () => caches,
    locks: () => globalThis.navigator.locks,
  };
  const settle = async (): Promise<void> => {
    for (let turn = 0; turn < 20; turn += 1) await new Promise(setImmediate);
  };
  const first = page(storage);
  first.queue.add(first.source, note('one'), [file('a.png')], at(7, 8));
  await settle();
  const second = page(storage);
  await second.queue.findLeft(second.source, 'me');
  await settle();
  assert.deepEqual(second.names(), []);

  // A page that ended holds no lock.
  const later = page({ ...storage, locks: () => noLock });
  await later.queue.findLeft(later.source, 'other');
  assert.deepEqual(later.names(), []);
  await later.queue.findLeft(later.source, 'me');
  assert.deepEqual(later.names(), ['a.png failed']);
  assert.equal(later.queue.state().images[0]?.note.name, 'Name of one');
  later.release('a.png');
  later.queue.retry(later.ids());
  await later.queue.settled();
  assert.deepEqual(later.log, ['upload a.png', 'store a.png in one at 7,8']);
  const last = page({ ...storage, locks: () => noLock });
  await last.queue.findLeft(last.source, 'me');
  assert.deepEqual(last.names(), []);
  first.release('a.png');
  await first.queue.settled();
});

await test('a sign-out during the read of the storage takes no image', async () => {
  const stored = memoryCaches();
  const first = page({ caches: () => stored });
  first.queue.add(first.source, note('one'), [file('a.png')], at(7));
  await first.queue.keeps('me');
  const { promise: reads, resolve: read } = Promise.withResolvers<void>();
  const { promise: reached, resolve: reach } = Promise.withResolvers<void>();
  const slow: ImageCaches = {
    ...stored,
    open: async (name) => {
      reach();
      await reads;
      return stored.open(name);
    },
  };
  const next = page({ caches: () => slow, locks: () => noLock });
  const found = next.queue.findLeft(next.source, 'me');
  await reached;
  await next.queue.removeAccount('me');
  read();
  await Promise.race([found, new Promise((done) => setTimeout(done, 50))]);
  assert.deepEqual(next.names(), []);
  first.release('a.png');
  await first.queue.settled();
});

await test('a sign-out that removes the work leaves no image', async () => {
  const caches = memoryCaches();
  const { queue, source, names, log, release } = page({ caches: () => caches });
  queue.add(source, note('one'), [file('a.png')], at(7));
  await queue.removeAccount('me');
  assert.deepEqual(names(), []);
  release('a.png');
  await queue.settled();
  assert.ok(!log.some((line) => line.startsWith('store')));
  const next = page({ caches: () => caches, locks: () => noLock });
  await next.queue.findLeft(next.source, 'me');
  assert.deepEqual(next.names(), []);
});

/** A page that ended, so nothing holds its locks. */
const ended = (caches: ImageCaches): Partial<ImageQueuePorts> => ({
  caches: () => caches,
  locks: () => noLock,
});

await test('a sign-out ends the work and leaves the files to their account', async () => {
  const caches = memoryCaches();
  const { queue, source, names, log, release, guarded } = page(ended(caches));
  const files = ['a.png', 'b.png'].map(file);
  queue.add(source, note('one'), files, at(7));
  while (log.length === 0) await new Promise(setImmediate);
  await queue.stop();
  assert.deepEqual(names(), []);
  assert.equal(guarded(), false);
  for (const { name } of files) release(name);
  await queue.settled();
  assert.deepEqual(log, ['upload a.png']);

  await queue.findLeft(source, 'other');
  assert.deepEqual(names(), []);
  await queue.findLeft(source, 'me');
  assert.deepEqual(names(), ['a.png failed', 'b.png failed']);
});

await test('a sign-out ends the request that runs', async () => {
  const ends = Promise.withResolvers<string>();
  const { queue, source } = page(
    {},
    {
      upload: (_note, _file, signal) => {
        signal.addEventListener('abort', () => ends.resolve('ended'));
        return new Promise(() => {});
      },
    },
  );
  queue.add(source, note('one'), [file('a.png')], at(7));
  await new Promise(setImmediate);
  await queue.stop();
  assert.equal(await ends.promise, 'ended');
});

await test('an image that the device could not store stays in the page', async () => {
  const full = memoryCaches(true);
  const { queue, source, names, guarded } = page(ended(full), {
    upload: () => Promise.reject(new Error('lost')),
  });
  queue.add(source, note('one'), [file('a.png')], at(7));
  assert.equal(await queue.keeps('me'), false);
  await queue.settled();
  assert.deepEqual(names(), ['a.png failed']);
  assert.equal(queue.state().images[0]?.isKept, false);
  assert.equal(guarded(), true);
  await queue.stop();
  assert.deepEqual(names(), ['a.png failed']);
  await queue.clear();
  assert.deepEqual(names(), []);
  assert.equal(guarded(), false);

  const stored = page(ended(memoryCaches()), {
    upload: () => Promise.reject(new Error('lost')),
  });
  stored.queue.add(stored.source, note('one'), [file('a.png')], at(7));
  assert.equal(await stored.queue.keeps('me'), true);
  await stored.queue.settled();
  assert.equal(stored.queue.state().images[0]?.isKept, true);
  assert.equal(stored.guarded(), false);
});

await test('images that a page left keep the order and the place of the last one', async () => {
  const caches = memoryCaches();
  const first = page(ended(caches));
  first.open('one');
  const files = ['a.png', 'b.png', 'c.png'].map(file);
  first.queue.add(first.source, note('one'), files, at(7));
  first.release('a.png');
  while (first.names().length === 3) await new Promise(setImmediate);

  const next = page(ended(caches));
  await next.queue.findLeft(next.source, 'me');
  assert.deepEqual(next.names(), ['b.png failed', 'c.png failed']);
  next.open('one');
  next.release('b.png');
  next.release('c.png');
  next.queue.retry(next.ids());
  await next.queue.settled();
  assert.deepEqual(
    next.log.filter((line) => line.startsWith('edit')),
    ['edit b.png in one at 50', 'edit c.png in one at 50'],
  );
});

await test('a file that is refused for good is not offered at the next start', async () => {
  const caches = memoryCaches();
  const { queue, source, release, names } = page(ended(caches));
  queue.add(source, note('one'), [file('bad.png')], at(7));
  release('bad.png');
  await queue.settled();
  assert.deepEqual(names(), ['bad.png failed']);
  await new Promise(setImmediate);
  const next = page(ended(caches));
  await next.queue.findLeft(next.source, 'me');
  assert.deepEqual(next.names(), []);
});

await test('an image that another tab used after the list is not taken', async () => {
  const caches = memoryCaches();
  const first = page(ended(caches));
  first.queue.add(first.source, note('one'), [file('a.png')], at(7));
  await first.queue.keeps('me');
  const next = page({
    caches: () => caches,
    locks: () => ({
      request: async (name, _options, run) => {
        first.release('a.png');
        await first.queue.settled();
        await run({ name, mode: 'exclusive' });
      },
    }),
  });
  await next.queue.findLeft(next.source, 'me');
  assert.deepEqual(next.names(), []);
});

await test('a person who can only read sends and writes nothing', async () => {
  const { queue, source, log, names, ids, release } = page();
  queue.setOnlyReads(new Set(['area']));
  queue.add(source, note('one'), [file('a.png')], at(7));
  await queue.settled();
  assert.deepEqual(log, []);
  assert.deepEqual(names(), ['a.png failed']);
  assert.equal(
    queue.state().images[0]?.problem,
    'You can only read this workspace now.',
  );
  queue.setOnlyReads(new Set());
  release('a.png');
  queue.retry(ids());
  await queue.settled();
  assert.deepEqual(names(), []);
});
