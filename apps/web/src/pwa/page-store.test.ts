import assert from 'node:assert/strict';
import test from 'node:test';
import { holdsEarlierPage, keepBuild } from './page-store.ts';

const urls = ['/assets/main-1.js', '/index.html', '/manifest.webmanifest'];
const pageOf = (main: string) =>
  `<link href="/manifest.webmanifest" /><script src="${main}"></script>`;

const refuse = () => Promise.reject(new Error('Not used.'));
const emptyCache: Cache = {
  add: refuse,
  addAll: refuse,
  delete: refuse,
  keys: refuse,
  match: refuse,
  matchAll: refuse,
  put: refuse,
};

/** Keeps one build and answers what the device then holds, in order. */
async function keptAfter(
  missing: readonly string[],
  page: string | null = pageOf('/assets/main-1.js'),
): Promise<readonly string[]> {
  const kept: string[] = [];
  const isWhole = await keepBuild(urls, 2, {
    keep: async (url) => {
      await Promise.resolve();
      if (missing.includes(url)) return false;
      kept.push(url);
      return true;
    },
    readPage: async () => (page === null ? null : new Response(page)),
    keepPage: async () => {
      kept.push('/index.html');
    },
  });
  assert.equal(isWhole, kept.includes('/index.html'));
  return kept;
}

await test('the page is the last file that the device keeps', async () => {
  const kept = await keptAfter([]);
  assert.equal(kept.length, 3);
  assert.equal(kept.at(-1), '/index.html');
});

await test('the device keeps no page when a file of the build is missing', async () => {
  assert.deepEqual(await keptAfter(['/assets/main-1.js']), [
    '/manifest.webmanifest',
  ]);
  assert.ok(!(await keptAfter([], null)).includes('/index.html'));
});

await test('the device keeps no page of a newer build', async () => {
  const kept = await keptAfter([], pageOf('/assets/main-2.js'));
  assert.ok(!kept.includes('/index.html'));
});

await test('the device keeps no page that names no file of the build', async () => {
  const kept = await keptAfter([], '<p>Sign in to this network.</p>');
  assert.ok(!kept.includes('/index.html'));
});

await test('only a whole earlier build stops an update with a missing file', async () => {
  const holds = (held: Record<string, readonly string[]>) =>
    holdsEarlierPage(
      {
        keys: async () => Object.keys(held),
        open: async (name) => ({
          ...emptyCache,
          match: async (url) =>
            typeof url === 'string' && held[name]?.includes(url) === true
              ? new Response()
              : undefined,
        }),
      },
      'notesapp-app-new',
    );
  assert.equal(await holds({ 'notesapp-app-old': ['/index.html'] }), true);
  assert.equal(await holds({ 'notesapp-app-old': ['/icon.svg'] }), false);
  assert.equal(
    await holds({
      'notesapp-app-new': ['/index.html'],
      'notesapp-pinned-v1': ['/index.html'],
    }),
    false,
  );
});
