import assert from 'node:assert/strict';
import test, { type TestContext } from 'node:test';
import {
  configureClient,
  createTask,
  getAccount,
  getAttachmentRevision,
} from './index.ts';
import { normalizeProblem } from './configure.ts';
import { failedStatus } from './usable-answer.ts';

const page = '<!doctype html><title>Welcome to the hotel</title>';
const html = (status = 200) =>
  new Response(page, {
    status,
    headers: { 'content-type': 'text/html; charset=utf-8' },
  });
const json = (text: string, status = 200) =>
  new Response(text, {
    status,
    headers: { 'content-type': 'application/json' },
  });

/** Answers each request with `answer` and counts them. */
function answerWith(t: TestContext, answer: () => Response) {
  configureClient('https://notes.invalid', undefined);
  return t.mock.method(globalThis, 'fetch', async () => answer()).mock;
}

const noAnswer = {
  'the first half of its JSON': () => json('{"accountId":"a","na'),
  'a page of the network': () => html(),
  'no body': () =>
    new Response('', {
      headers: { 'content-type': 'application/json', 'content-length': '0' },
    }),
  'no body and no type': () =>
    new Response(null, { headers: { 'content-length': '0' } }),
};

for (const [name, answer] of Object.entries(noAnswer))
  await test(`a 200 with ${name} counts as no answer, and goes one time`, async (t) => {
    const calls = answerWith(t, answer);
    const read = await getAccount();
    assert.equal(read.data, undefined);
    const problem = normalizeProblem(read.error, read.response);
    assert.equal(problem.status, 0);
    assert.equal(problem.code, 'transport_failed');
    assert.equal(failedStatus(read.response), 0);
    const write = await createTask({
      path: { workspaceId: 'w' },
      body: {
        id: 'task',
        mutationId: 'mutation',
        deviceId: 'device',
        occurrenceId: 'occurrence',
        title: 'Buy milk',
        position: 'a',
        description: '',
        due: null,
        priority: 4,
        assigneeId: null,
        repeat: null,
      },
    });
    assert.equal(write.data, undefined);
    assert.equal(calls.callCount(), 2);
  });

await test('a refusal keeps its status, also when a page brings it', async (t) => {
  for (const status of [401, 403, 502]) {
    answerWith(t, () => html(status));
    const { error, response } = await getAccount();
    assert.equal(normalizeProblem(error, response).status, status);
    assert.equal(failedStatus(response), status);
  }
});

await test('an answer that is not JSON still arrives', async (t) => {
  answerWith(
    t,
    () => new Response('png', { headers: { 'content-type': 'image/png' } }),
  );
  const { data, error } = await getAttachmentRevision({
    path: { workspaceId: 'w', revisionId: 'r' },
  });
  assert.equal(error, undefined);
  assert.ok(data instanceof Blob);
});

await test('a stored file with no bytes still arrives', async (t) => {
  answerWith(
    t,
    () =>
      new Response('', {
        headers: { 'content-type': 'image/png', 'content-length': '0' },
      }),
  );
  const { data, error } = await getAttachmentRevision({
    path: { workspaceId: 'w', revisionId: 'r' },
  });
  assert.equal(error, undefined);
  assert.ok(data instanceof Blob);
  assert.equal(data.size, 0);
});
