import assert from 'node:assert/strict';
import test, { type TestContext } from 'node:test';
import { configureClient } from '@tidynotebook/api-client';
import type { AppRun } from '../../lib/app-changes.ts';
import { undoRun } from './undo-run.ts';

const run: AppRun = {
  newest: {
    workspaceId: '11111111-1111-4111-8111-111111111111',
    changesetId: '22222222-2222-4222-8222-222222222222',
    revisionId: '33333333-3333-4333-8333-333333333333',
    fileId: '44444444-4444-4444-8444-444444444444',
    kind: 'note',
    path: 'Plan.md',
    deleted: false,
    at: '2026-12-24T10:00:00Z',
    before: null,
    linkUpdate: false,
    file: {
      headRevisionId: '33333333-3333-4333-8333-333333333333',
      path: 'Plan.md',
      deleted: false,
      restoredFrom: null,
    },
  },
  oldest: {
    workspaceId: '11111111-1111-4111-8111-111111111111',
    changesetId: '22222222-2222-4222-8222-222222222222',
    revisionId: '33333333-3333-4333-8333-333333333333',
    fileId: '44444444-4444-4444-8444-444444444444',
    kind: 'note',
    path: 'Plan.md',
    deleted: false,
    at: '2026-12-24T10:00:00Z',
    before: {
      revisionId: '55555555-5555-4555-8555-555555555555',
      path: 'Plan.md',
      deleted: false,
      sameApp: false,
    },
    linkUpdate: false,
    file: {
      headRevisionId: '33333333-3333-4333-8333-333333333333',
      path: 'Plan.md',
      deleted: false,
      restoredFrom: null,
    },
  },
  count: 1,
  linked: 0,
};

configureClient('https://notes.example', undefined);

function outcomeOf(t: TestContext, answer: () => Promise<Response>) {
  t.mock.method(globalThis, 'fetch', answer);
  return undoRun(run, 'device');
}

const problem = (status: number, code: string) => () =>
  Promise.resolve(
    Response.json(
      { type: 'about:blank', title: 'Refused', status, code, requestId: 'r' },
      { status, headers: { 'content-type': 'application/problem+json' } },
    ),
  );

await test('an undo without an answer says that it is not known if it is saved', async (t) => {
  for (const answer of [
    () => Promise.reject(new TypeError('Failed to fetch')),
    () => Promise.resolve(new Response('Bad gateway', { status: 502 })),
  ]) {
    const outcome = await outcomeOf(t, answer);
    assert.ok(!outcome.ok);
    assert.equal(outcome.stale, true);
    assert.equal(outcome.unanswered, true);
    assert.match(outcome.message, /not known if the undo is saved/);
  }
});

await test('a refusal of the server says why, and nothing is unknown', async (t) => {
  const stale = await outcomeOf(t, problem(409, 'stale_head'));
  assert.ok(!stale.ok);
  assert.equal(stale.stale, true);
  assert.equal(stale.unanswered, undefined);
  assert.match(stale.message, /Nothing was undone/);
  const taken = await outcomeOf(t, problem(409, 'path_conflict'));
  assert.ok(!taken.ok);
  assert.equal(taken.stale, false);
  assert.match(taken.message, /Another note uses the earlier name/);
});
