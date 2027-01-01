import assert from 'node:assert/strict';
import { test, type TestContext } from 'node:test';
import type { TagRename } from '@tidynotebook/api-client';
import { showAccount } from '../../app/shown-account.ts';
import { webLogger } from '../../logging.ts';
import { problemOf } from './tag-rename-problem.ts';
import { createRenameRuns, sendStep } from './tag-rename-runs.ts';

const renameId = '3b2f1c1e-5a0a-4f7e-9d5e-0f5d2f7c1a11';
const workspaceId = '7f1a5f6e-1d5b-4c53-8d0b-1a5b0f1f2a10';

const accountId = 'me';
const show = (accountId: string) =>
  showAccount({ accountId, confirmed: true, recheck: () => undefined });
show(accountId);

const rename = (over: Partial<TagRename>): TagRename => ({
  renameId,
  from: 'area',
  to: 'field',
  state: 'renaming',
  startedAt: '2026-12-25T04:00:00.000Z',
  undoUntil: '2027-01-01T04:00:00.000Z',
  waiting: 5,
  renamed: 0,
  kept: 0,
  undone: 0,
  notUndone: 0,
  ...over,
});

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: {
      'content-type':
        status === 200 ? 'application/json' : 'application/problem+json',
    },
  });

/** Answers each request with `answer`, which gets the action of the step. */
function serve(
  t: TestContext,
  answer: (action: string, signal: AbortSignal) => Response | Promise<Response>,
): string[] {
  const asked: string[] = [];
  t.mock.method(
    globalThis,
    'fetch',
    async (input: RequestInfo | URL, init?: RequestInit) => {
      const request = new Request(input, init);
      const action = /"action":"(\w+)"/.exec(await request.text())?.[1] ?? '';
      asked.push(action);
      return answer(action, request.signal);
    },
  );
  return asked;
}

const step = (signal = new AbortController().signal) =>
  sendStep(workspaceId, renameId, 'rename', signal);

void test('a request with no answer from the server is tried again later', async (t) => {
  serve(t, () => {
    throw new TypeError('Failed to fetch');
  });
  assert.deepEqual(await step(), { kind: 'later' });
});

void test('a server with a problem of its own is tried again later', async (t) => {
  serve(t, () => json({ code: 'internal_error', status: 503 }, 503));
  assert.deepEqual(await step(), { kind: 'later' });
});

void test('a full storage stops the steps and says what to do', async (t) => {
  serve(t, () => json({ code: 'tag_rename_storage', status: 413 }, 413));
  const answer = await step();
  assert.equal(answer.kind, 'refused');
  assert.match(
    answer.kind === 'refused' ? answer.message : '',
    /Trash.*select Continue/,
  );
});

void test('an undo does not wait for a step with no answer', async (t) => {
  const asked = serve(t, (action, signal) =>
    action === 'undo'
      ? json(rename({ state: 'undone', waiting: 0 }))
      : new Promise((_, reject) => {
          signal.addEventListener('abort', () => reject(signal.reason));
        }),
  );
  const runs = createRenameRuns(accountId, workspaceId);
  const running = runs.run(renameId, 'rename', () => {});
  await new Promise((resolve) => {
    setImmediate(resolve);
  });
  void runs.run(renameId, 'undo', () => {});
  await running;
  assert.deepEqual(asked, ['rename', 'undo']);
  assert.deepEqual(
    [runs.state().working, runs.state().renames?.[0]?.state],
    [null, 'undone'],
  );
});

void test('the message of a lost connection does not speak of work on this device', () => {
  assert.equal(
    problemOf({ status: 0 }),
    'The server could not be reached. Try again.',
  );
  assert.equal(
    problemOf({ code: 'route_not_found', status: 404 }),
    'The server cannot do this yet. Try again later.',
  );
});

void test('each refusal of a rename has its own sentence', (t) => {
  t.mock.method(webLogger, 'emit', () => {});
  for (const code of [
    'tag_rename_open',
    'tag_rename_limit',
    'tag_rename_newer',
    'tags_unread',
  ])
    assert.notEqual(
      problemOf({ code, status: 409 }),
      problemOf({ code: 'a_new_reason', status: 409 }),
    );
});

void test('a rename whose last step changed notes and then failed has stopped', async (t) => {
  let renamed = 2;
  let steps = 0;
  const lists: (() => void)[] = [];
  serve(t, (action) => {
    if (action === '') {
      setImmediate(() => lists.shift()?.());
      return json({ renames: [rename({ waiting: 5 - renamed, renamed })] });
    }
    steps += 1;
    if (steps === 1) return json(rename({ waiting: 3, renamed }));
    renamed = 4;
    return json({ code: 'tag_rename_storage', status: 413 }, 413);
  });
  const nextList = () => new Promise<void>((resolve) => lists.push(resolve));
  const runs = createRenameRuns(accountId, workspaceId);
  const first = nextList();
  await runs.run(renameId, 'rename', () => {});
  await first;
  assert.deepEqual(
    [runs.state().renames?.[0]?.renamed, runs.state().stopped],
    [4, true],
  );
  renamed = 5;
  await runs.read();
  assert.equal(runs.state().stopped, false);
  assert.notEqual(runs.state().failure, null);
});

void test('a failure goes away only when its action is complete', async (t) => {
  serve(t, (action) =>
    action === ''
      ? json({ renames: [rename({ state: 'renamed', waiting: 0 })] })
      : json({ code: 'tag_rename_storage', status: 413 }, 413),
  );
  for (const action of ['rename', 'undo'] as const) {
    const runs = createRenameRuns(accountId, workspaceId);
    await runs.run(renameId, action, () => {});
    await runs.read();
    assert.equal(runs.state().failure === null, action === 'rename');
  }
});

void test('a rename sends no step after its account left the page', async (t) => {
  t.after(() => show(accountId));
  const asked = serve(t, () => {
    show('other');
    return json(rename({ waiting: 3, renamed: 2 }));
  });
  const runs = createRenameRuns(accountId, workspaceId);
  await runs.run(renameId, 'rename', () => {});
  assert.deepEqual(asked, ['rename']);
  assert.match(runs.state().failure?.message ?? '', /select Continue/i);
});
