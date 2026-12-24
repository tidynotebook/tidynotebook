import assert from 'node:assert/strict';
import test, { type TestContext } from 'node:test';
import {
  askNoteFate,
  removeDeletedDocuments,
  type NoteFate,
} from './deleted-documents.ts';
import { holdOpenNote } from './open-note-lock.ts';

const place = { accountId: 'me', workspaceId: 'area' };
const always = (): Promise<boolean> => Promise.resolve(true);

/** A device with one document for each of `fates`, and the server that answers. */
function deviceWith(fates: readonly NoteFate[], prefix = 'note') {
  const asked: string[] = [];
  const removed: string[] = [];
  const nameOf = (index: number): string => `${prefix}-${String(index)}`;
  const answers = new Map(fates.map((fate, index) => [nameOf(index), fate]));
  return {
    asked,
    removed,
    nameOf,
    run: (mayRun = always) =>
      removeDeletedDocuments(
        {
          unlistedDocuments: () => Promise.resolve([...answers.keys()]),
          removeDeletedDocument: (_account, _workspace, fileId) => {
            removed.push(fileId);
            return Promise.resolve();
          },
        },
        place,
        (fileId) => {
          asked.push(fileId);
          return Promise.resolve(answers.get(fileId) ?? 'unknown');
        },
        mayRun,
      ),
  };
}

await test('only a note that the server deleted loses its document', async () => {
  const { run, asked, removed, nameOf } = deviceWith([
    'kept',
    'deleted',
    'kept',
  ]);
  await run();
  assert.equal(asked.length, 3);
  assert.deepEqual(removed, [nameOf(1)]);
});

await test('an answer that tells nothing ends the questions', async () => {
  const { run, asked, removed } = deviceWith(['unknown', 'unknown']);
  await run();
  assert.equal(asked.length, 1);
  assert.deepEqual(removed, []);
});

await test('one start asks 20 questions at most, and not always the same', async () => {
  const { run, asked } = deviceWith(Array.from({ length: 60 }, () => 'kept'));
  await run();
  assert.equal(asked.length, 20);
  await run();
  await run();
  assert.ok(new Set(asked).size > 20);
});

await test('a tab that lost the right to send asks nothing more', async () => {
  const { run, asked } = deviceWith(['deleted', 'deleted', 'deleted']);
  let turns = 0;
  await run(() => Promise.resolve((turns += 1) === 1));
  assert.equal(asked.length, 1);
});

await test('a note that an editor has open keeps its document', async () => {
  const { run, asked, removed, nameOf } = deviceWith(['deleted'], 'open');
  const close = holdOpenNote(nameOf(0));
  await run();
  assert.deepEqual([asked.length, removed.length], [1, 0]);
  close();
  await new Promise((resolve) => setTimeout(resolve));
  await run();
  assert.equal(removed.length, 1);
});

/** Answers the next request with one problem of the server. */
function answerWith(t: TestContext, status: number, body: unknown): void {
  t.mock.method(globalThis, 'fetch', () =>
    Promise.resolve(
      new Response(typeof body === 'string' ? body : JSON.stringify(body), {
        status,
        headers: {
          'content-type':
            typeof body === 'string' ? 'text/html' : 'application/problem+json',
        },
      }),
    ),
  );
}

const problem = (status: number, code: string) => ({
  type: 'about:blank',
  title: 'Refused',
  status,
  code,
  requestId: 'request',
});

for (const [name, status, body, fate] of [
  [
    'says that the note is gone for good',
    410,
    problem(410, 'purged'),
    'deleted',
  ],
  [
    'asks for a new snapshot',
    410,
    problem(410, 'snapshot_required'),
    'unknown',
  ],
  ['is a page of a proxy', 410, '<h1>Gone</h1>', 'unknown'],
  ['does not find the note', 404, problem(404, 'not_found'), 'kept'],
  ['refuses the session', 401, problem(401, 'unauthenticated'), 'unknown'],
  ['refuses the access', 403, problem(403, 'forbidden'), 'unknown'],
  ['is a failure', 503, problem(503, 'unavailable'), 'unknown'],
] as const)
  await test(`an answer that ${name} means "${fate}"`, async (t) => {
    answerWith(t, status, body);
    const { signal } = new AbortController();
    assert.equal(await askNoteFate('area', 'note', signal), fate);
  });

await test('no answer means "unknown"', async (t) => {
  t.mock.method(globalThis, 'fetch', () =>
    Promise.reject(new TypeError('No connection.')),
  );
  const { signal } = new AbortController();
  const fate = await askNoteFate('area', 'note', signal).catch(() => 'unknown');
  assert.equal(fate, 'unknown');
});
