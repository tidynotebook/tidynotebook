import assert from 'node:assert/strict';
import test, { type TestContext } from 'node:test';
import { configureClient } from '@tidynotebook/api-client';
import { showAccount } from '../../app/shown-account.ts';
import { runImport } from './run-import.ts';
import type { TaskSender } from './send-tasks.ts';
import type { ImportState } from './use-import.ts';

const accountId = 'me';
showAccount({ accountId, confirmed: true, recheck: () => undefined });
const workspaceId = '10000000-0000-4000-8000-000000000000';
const importId = '20000000-0000-4000-8000-000000000000';

/** Runs one import of `a.md`, and gives each state that the person sees. */
function run(
  t: TestContext,
  names: readonly (readonly string[])[],
  complete: () => Response,
  sender?: TaskSender,
  signal = new AbortController().signal,
  bytes = [0x61],
) {
  configureClient('https://notes.invalid', undefined);
  const requests: string[] = [];
  t.mock.method(globalThis, 'fetch', async (request: Request) => {
    const action = request.url.split('/').at(-1);
    requests.push(`${request.method} ${action}`);
    if (action === 'imports')
      return Response.json({ importId, partBytes: 1_000_000 });
    if (request.method === 'DELETE') return Response.json({ removed: true });
    return action === 'complete'
      ? complete()
      : Response.json({ partNumber: 1, size: 1 });
  });
  const states: ImportState[] = [];
  let reads = 0;
  let syncs = 0;
  const finished = runImport({
    preview: {
      step: 'preview',
      source: {
        name: '',
        files: [
          {
            path: 'a.md',
            size: 1,
            origin: 0,
            read: () => Promise.resolve(new Uint8Array(bytes)),
          },
        ],
      },
      held: [],
      heldTasks: new Set(),
      problem: '',
    },
    choices: { folder: '', newFolder: false, sameName: 'keep-both' },
    sender,
    place: { accountId, workspaceId },
    signal,
    readNames: () =>
      Promise.resolve(names[Math.min(reads++, names.length - 1)] ?? []),
    isOpen: () => true,
    requestSync: () => {
      syncs += 1;
    },
    show: (state) => states.push(state),
  });
  return { requests, states, finished, syncs: () => syncs };
}

await test('a name that came after the preview asks again and sends nothing', async (t) => {
  const { requests, states, finished } = run(t, [['A.md']], () =>
    Response.json({}),
  );
  await finished;
  const last = states.at(-1);
  assert.ok(last?.step === 'preview');
  assert.deepEqual(last.held, ['A.md']);
  assert.match(last.problem, /More names/);
  assert.deepEqual(requests, []);
});

await test('files that cannot come in are named in the preview', async (t) => {
  const { requests, states, finished } = run(
    t,
    [[]],
    () => Response.json({}),
    undefined,
    undefined,
    [0, 1, 2, 0xff],
  );
  await finished;
  const last = states.at(-1);
  assert.ok(last?.step === 'preview');
  assert.match(last.problem, /None of these files/);
  assert.deepEqual(
    last.source.files.map(({ refused }) => refused),
    ['damaged'],
  );
  assert.deepEqual(requests, []);
});

await test('a cancel after a lost answer shows the names of the workspace now', async (t) => {
  const { requests, states, finished, syncs } = run(t, [[], ['a.md']], () =>
    Response.json(
      { status: 504, code: 'unexpected_response' },
      { status: 504 },
    ),
  );
  await finished;
  const failed = states.at(-1);
  assert.ok(failed?.step === 'failed');
  assert.equal(syncs(), 0);
  failed.cancel();
  while (states.at(-1)?.step !== 'preview')
    await new Promise((resolve) => setImmediate(resolve));
  const last = states.at(-1);
  assert.ok(last?.step === 'preview');
  assert.deepEqual(last.held, ['a.md']);
  assert.match(last.problem, /can be in the workspace already/);
  assert.equal(syncs(), 1);
  assert.equal(requests.at(-1), `DELETE ${importId}`);
});

const oneNote = () =>
  Response.json({
    notes: 1,
    attachments: 0,
    skipped: { files: 0, kinds: [] },
  });

await test('a stop of the to-dos keeps the notes and tells the rest', async (t) => {
  const stopper = new AbortController();
  const { states, finished } = run(
    t,
    [[]],
    oneNote,
    {
      total: 3,
      report: () => ({ added: 1, existing: 0, refused: 0, unassigned: 0 }),
      send: () => {
        stopper.abort();
        return Promise.reject(new Error('offline'));
      },
    },
    stopper.signal,
  );
  await finished;
  const last = states.at(-1);
  assert.ok(last?.step === 'done');
  assert.equal(
    last.sentence,
    'Imported 1 note. Added 1 task. 2 tasks did not come in.',
  );
});

await test('the to-dos come after the notes, and go on after an error', async (t) => {
  let sends = 0;
  const added = { added: 0, existing: 0, refused: 0, unassigned: 0 };
  const { requests, states, finished } = run(t, [[]], oneNote, {
    total: 2,
    report: () => added,
    send: () => {
      sends += 1;
      assert.equal(requests.at(-1), 'POST complete');
      if (sends === 1) return Promise.reject(new Error('offline'));
      added.added = 2;
      return Promise.resolve();
    },
  });
  await finished;
  const failed = states.at(-1);
  assert.ok(failed?.step === 'failed' && failed.retry === 'tasks');
  assert.match(failed.problem, /^Your notes are in the workspace/);
  const before = requests.length;
  failed.run();
  while (states.at(-1)?.step !== 'done')
    await new Promise((resolve) => setImmediate(resolve));
  const last = states.at(-1);
  assert.ok(last?.step === 'done');
  assert.equal(last.sentence, 'Imported 1 note. Added 2 tasks.');
  assert.equal(requests.length, before);
});
