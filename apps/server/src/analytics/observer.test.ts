import assert from 'node:assert/strict';
import test from 'node:test';
import {
  analyticsToolNames,
  defaultAnalyticsPolicy,
  verifyActor,
} from '@tidynotebook/core';
import { createMcpTools, retiredTools } from '../mcp/registry.ts';
import type { ResolvedActor } from '../auth/actor.ts';
import {
  accountMadeReporter,
  analyticsObserver,
  assistantConnectedReporter,
  clientOf,
  signInReporter,
  toolCallListener,
  type ObservedRequest,
} from './observer.ts';
import {
  analyticsOffRecorder,
  type Analytics,
  type CaptureContext,
} from './recorder.ts';

const accountId = '00000000-0000-4000-8000-000000000001';

type Call = {
  kind: string;
  context: CaptureContext;
  value: unknown;
  key?: string | undefined;
  at?: Date | undefined;
};

function fakeAnalytics(): { analytics: Analytics; calls: Call[] } {
  const calls: Call[] = [];
  const analytics: Analytics = {
    ...analyticsOffRecorder,
    policy: defaultAnalyticsPolicy,
    capture: (context, name, properties) => {
      calls.push({ kind: 'capture', context, value: { name, properties } });
    },
    record: (context, event, key, at) => {
      calls.push({ kind: 'record', context, value: event, key, at });
    },
    markActive: (context, client) => {
      calls.push({ kind: 'active', context, value: client });
    },
  };
  return { analytics, calls };
}

function resolved(overrides: Partial<ResolvedActor> = {}): ResolvedActor {
  const actor = verifyActor(accountId, []);
  if (!actor.ok) throw new Error('The test actor is not valid.');
  return {
    actor: actor.value,
    standing: 'active',
    authUserId: 'auth-user',
    sessionId: 'session',
    email: null,
    name: null,
    consent: null,
    ...overrides,
  };
}

function request(
  headers: Record<string, string> = {},
  body: unknown = {},
  params: unknown = {},
): ObservedRequest {
  return { headers, body, params };
}

await test('a new account reports how it came in and the channel tag of its link', () => {
  const { analytics, calls } = fakeAnalytics();
  const report = accountMadeReporter(analytics, { trialSeconds: null });
  report(accountId, { method: 'open', ref: 'hn', headers: {} });
  report(accountId, { method: 'google', ref: 'reddit', headers: undefined });
  report(accountId, { method: 'invitation', ref: null, headers: {} });
  assert.deepEqual(
    calls.map((call) => call.value),
    [
      ['open', 'hn'],
      ['google', 'reddit'],
      ['invitation', 'none'],
    ].map(([method, ref]) => ({
      name: 'account.signed_up',
      properties: { method, ref },
    })),
  );
});

await test('a new account with a trial reports both, and keeps the refusal of the browser', () => {
  const { analytics, calls } = fakeAnalytics();
  const report = accountMadeReporter(analytics, { trialSeconds: 60 });
  report(accountId, { method: 'open', ref: 'hn', headers: { dnt: '1' } });
  report(accountId, {
    method: 'google',
    ref: null,
    headers: new Headers({ 'sec-gpc': '1' }),
  });
  assert.deepEqual(
    calls.map((call) => call.value),
    [
      { name: 'account.signed_up', properties: { method: 'open', ref: 'hn' } },
      { name: 'trial.started', properties: {} },
      {
        name: 'account.signed_up',
        properties: { method: 'google', ref: 'none' },
      },
      { name: 'trial.started', properties: {} },
    ],
  );
  for (const call of calls)
    assert.deepEqual(call.context, { accountId, doNotTrack: true });
});

await test('the client comes from the credential of the actor', () => {
  assert.equal(clientOf(resolved()), 'web');
  assert.equal(clientOf(resolved({ sessionId: null })), 'api');
  assert.equal(clientOf(resolved({ delegatedGrantId: 'grant' })), 'mcp');
});

await test('a successful operation marks the account active and records its events', () => {
  const { analytics, calls } = fakeAnalytics();
  const observe = analyticsObserver(analytics, { actorOf: () => resolved() });
  observe('createWorkspace', request(), {
    status: 201,
    mediaType: 'application/json',
    body: {},
  });
  assert.deepEqual(
    calls.map((call) => call.kind),
    ['active', 'record'],
  );
  assert.deepEqual(calls[1]?.value, {
    name: 'workspace.created',
    properties: {},
  });
  assert.deepEqual(calls[1]?.context, { accountId });
});

await test('a failed, anonymous or passive operation records nothing', () => {
  const { analytics, calls } = fakeAnalytics();
  analyticsObserver(analytics, { actorOf: () => resolved() })(
    'createWorkspace',
    request(),
    { status: 409, mediaType: 'application/json', body: {} },
  );
  analyticsObserver(analytics, { actorOf: () => undefined })(
    'createWorkspace',
    request(),
    { status: 201, mediaType: 'application/json', body: {} },
  );
  analyticsObserver(analytics, { actorOf: () => resolved() })(
    'ingestClientBatch',
    request(),
    { status: 202, mediaType: 'application/json', body: undefined },
  );
  assert.deepEqual(calls, []);
});

await test('a request with DNT or GPC records nothing and uses no allowance', () => {
  const { analytics, calls } = fakeAnalytics();
  let time = 0;
  const observe = analyticsObserver(analytics, {
    actorOf: () => resolved(),
    now: () => time,
  });
  const answer = { status: 200, mediaType: 'application/json', body: {} };
  for (const header of [{ dnt: '1' }, { 'sec-gpc': '1' }]) {
    observe('createWorkspace', request(header), answer);
    observe('updateFile', request(header, {}, { fileId: 'n1' }), answer);
  }
  assert.equal(calls.length, 0);
  // The tracked edit of the same hour still counts.
  time = 1;
  observe('updateFile', request({}, {}, { fileId: 'n1' }), answer);
  assert.deepEqual(
    calls.map((call: Call) => call.kind),
    ['active', 'record'],
  );
});

await test('a mutation records its events once, keyed by its workspace receipt', () => {
  const keys: (string | undefined)[] = [];
  const { analytics, calls } = fakeAnalytics();
  const observe = analyticsObserver(
    {
      ...analytics,
      record: (context, event, key) => {
        keys.push(key);
        analytics.record(context, event, key);
      },
    },
    { actorOf: () => resolved() },
  );
  const body = {
    mutationId: 'm1',
    task: { id: 't1' },
  };
  const answer = { status: 200, mediaType: 'application/json', body: {} };
  observe('createTask', request({}, body, { workspaceId: 'w1' }), answer);
  observe('createTask', request({}, body, { workspaceId: 'w1' }), answer);
  // The same mutation id in another workspace is another receipt.
  observe('createTask', request({}, body, { workspaceId: 'w2' }), answer);
  assert.equal(calls.filter((call) => call.kind === 'record').length, 2);
  assert.deepEqual(keys, ['createTask:w1:m1:0', 'createTask:w2:m1:0']);
});

await test('an answer that repeats a stored outcome records nothing', () => {
  const { analytics, calls } = fakeAnalytics();
  const observe = analyticsObserver(analytics, { actorOf: () => resolved() });
  const replayed = {
    status: 200,
    mediaType: 'application/json',
    body: { notes: 4 },
    replayed: true,
  } as const;
  // A receipt replay on a fresh replica, which has no key in memory.
  observe(
    'updateFile',
    request({}, { mutationId: 'm2' }, { workspaceId: 'w1', fileId: 'f1' }),
    replayed,
  );
  observe(
    'commitChangeset',
    request({}, { mutationId: 'm3' }, { workspaceId: 'w1' }),
    replayed,
  );
  // A saved import result that a retry of the completion reads again.
  observe(
    'completeWorkspaceImport',
    request({}, {}, { workspaceId: 'w1', importId: 'i1' }),
    replayed,
  );
  // Not even the activity of the day: a replay after midnight is no new use.
  assert.deepEqual(calls, []);
});

await test('an invite batch counts only the invitations it made', () => {
  const { analytics, calls } = fakeAnalytics();
  analyticsObserver(analytics, { actorOf: () => resolved() })(
    'createWorkspaceInvites',
    request({}, { role: 'editor', emails: ['a', 'b', 'c'] }),
    {
      status: 200,
      mediaType: 'application/json',
      body: {
        results: [
          { email: 'a', outcome: 'created' },
          { email: 'b', outcome: 'already_member' },
          { email: 'c', outcome: 'pending_limit' },
        ],
      },
    },
  );
  assert.deepEqual(
    calls.filter((call) => call.kind === 'record').map((call) => call.value),
    [{ name: 'workspace.member_invited', properties: { role: 'editor' } }],
  );
});

await test('a note edit is reported once per note and hour, with one id on every replica', () => {
  const answer = { status: 200, mediaType: 'application/json', body: {} };
  const update = request({}, {}, { workspaceId: 'w1', fileId: 'n1' });
  let time = 0;
  const replica = () => {
    const fake = fakeAnalytics();
    const observe = analyticsObserver(fake.analytics, {
      actorOf: () => resolved(),
      now: () => time,
    });
    return {
      observe,
      edits: () => fake.calls.filter((c) => c.kind === 'record'),
    };
  };
  const first = replica();
  const second = replica();
  first.observe('updateFile', update, answer);
  first.observe('updateFile', update, answer);
  second.observe('updateFile', update, answer);
  time = 3_600_000;
  first.observe('updateFile', update, answer);
  assert.deepEqual(
    first.edits().map((call) => call.key),
    ['edit:w1:n1:0', 'edit:w1:n1:1'],
  );
  // The other replica sends the same id for the same note and hour.
  assert.deepEqual(
    second.edits().map((call) => call.key),
    ['edit:w1:n1:0'],
  );
  assert.deepEqual(first.edits()[0]?.value, {
    name: 'note.edited',
    properties: { client: 'web' },
  });
});

await test('the hour key and the time of a note edit come from one clock reading', () => {
  const answer = { status: 200, mediaType: 'application/json', body: {} };
  const update = request({}, {}, { workspaceId: 'w1', fileId: 'n1' });
  const readings = [3_599_999, 3_600_000];
  const fake = fakeAnalytics();
  const observe = analyticsObserver(fake.analytics, {
    actorOf: () => resolved(),
    now: () => readings.shift() ?? 7_200_000,
  });
  observe('updateFile', update, answer);
  const edit = fake.calls.find((call) => call.kind === 'record');
  assert.equal(edit?.key, 'edit:w1:n1:0');
  assert.equal(edit?.at?.getTime(), 3_599_999);
});

await test('an installation with analytics off observes nothing', () => {
  const { calls } = fakeAnalytics();
  analyticsObserver(analyticsOffRecorder, { actorOf: () => resolved() })(
    'createWorkspace',
    request(),
    { status: 201, mediaType: 'application/json', body: {} },
  );
  assert.deepEqual(calls, []);
});

await test('a tool call names a known tool or other', () => {
  const { analytics, calls } = fakeAnalytics();
  const listen = toolCallListener(analytics);
  listen(accountId, 'search_notes', 'ok', false);
  listen(accountId, 'made_up_tool', 'refused', false);
  listen(accountId, 'search_notes', 'ok', true);
  assert.deepEqual(
    calls.map((call) => call.value),
    [
      {
        name: 'assistant.tool_called',
        properties: { tool: 'search_notes', outcome: 'ok' },
      },
      {
        name: 'assistant.tool_called',
        properties: { tool: 'other', outcome: 'refused' },
      },
    ],
  );
});

await test('a sign-in is reported for its account unless the browser asks not to be tracked', async () => {
  const { analytics, calls } = fakeAnalytics();
  const lookups: string[] = [];
  const report = signInReporter(analytics, {
    sessionAccount: (authUserId) => {
      lookups.push(authUserId);
      return Promise.resolve(authUserId === 'known' ? accountId : null);
    },
  });
  report('known', new Headers());
  report('unknown', new Headers());
  report('known', new Headers({ dnt: '1' }));
  await new Promise((resolve) => setImmediate(resolve));
  assert.deepEqual(lookups, ['known', 'unknown']);
  assert.deepEqual(calls, [
    {
      kind: 'capture',
      context: { accountId },
      value: { name: 'account.signed_in', properties: {} },
    },
  ]);
});

await test('the catalog names every live and every retired tool of the MCP server', () => {
  const known = [
    ...createMcpTools().map((tool) => tool.definition.name),
    ...retiredTools.keys(),
  ].sort();
  const catalog = analyticsToolNames
    .filter((name) => name !== 'other')
    .toSorted();
  assert.deepEqual(catalog, known);
});

await test('a new assistant is reported with its provider unless the browser asks not to be tracked', async () => {
  const { analytics, calls } = fakeAnalytics();
  const report = assistantConnectedReporter(analytics, {
    sessionAccount: (authUserId) =>
      Promise.resolve(authUserId === 'known' ? accountId : null),
  });
  report('known', 'claude', new Headers());
  report('unknown', 'chatgpt', new Headers());
  report('known', 'other', new Headers({ 'sec-gpc': '1' }));
  report('known', 'other', new Headers({ dnt: '1' }));
  await new Promise((resolve) => setImmediate(resolve));
  assert.deepEqual(calls, [
    {
      kind: 'capture',
      context: { accountId },
      value: {
        name: 'assistant.connected',
        properties: { provider: 'claude' },
      },
    },
  ]);
  const off = fakeAnalytics();
  const lookups: string[] = [];
  assistantConnectedReporter(
    { ...off.analytics, policy: null },
    {
      sessionAccount: (authUserId) => {
        lookups.push(authUserId);
        return Promise.resolve(accountId);
      },
    },
  )('known', 'claude', new Headers());
  assert.deepEqual(lookups, []);
});
