import assert from 'node:assert/strict';
import test from 'node:test';
import { defaultAnalyticsPolicy, verifyActor } from '@notesapp/core';
import type { ResolvedActor } from '../auth/actor.ts';
import {
  analyticsObserver,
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

type Call = { kind: string; context: CaptureContext; value: unknown };

function fakeAnalytics(): { analytics: Analytics; calls: Call[] } {
  const calls: Call[] = [];
  const analytics: Analytics = {
    ...analyticsOffRecorder,
    policy: defaultAnalyticsPolicy,
    capture: (context, name, properties) => {
      calls.push({ kind: 'capture', context, value: { name, properties } });
    },
    record: (context, event) => {
      calls.push({ kind: 'record', context, value: event });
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
  assert.equal(calls[1]?.context.doNotTrack, false);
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
    'recordAnalyticsEvents',
    request(),
    { status: 202, mediaType: 'application/json', body: undefined },
  );
  assert.deepEqual(calls, []);
});

await test('the observer passes Do Not Track to the recorder', () => {
  const { analytics, calls } = fakeAnalytics();
  analyticsObserver(analytics, { actorOf: () => resolved() })(
    'createWorkspace',
    request({ 'sec-gpc': '1' }),
    { status: 201, mediaType: 'application/json', body: {} },
  );
  assert.ok(calls.every((call) => call.context.doNotTrack === true));
});

await test('a note edit is reported once per note and hour', () => {
  const { analytics, calls } = fakeAnalytics();
  let time = 0;
  const observe = analyticsObserver(analytics, {
    actorOf: () => resolved(),
    now: () => time,
  });
  const update = request({}, {}, { fileId: 'n1' });
  observe('updateFile', update, {
    status: 200,
    mediaType: 'application/json',
    body: {},
  });
  observe('updateFile', update, {
    status: 200,
    mediaType: 'application/json',
    body: {},
  });
  time = 3_600_000;
  observe('updateFile', update, {
    status: 200,
    mediaType: 'application/json',
    body: {},
  });
  const edits = calls.filter((call) => call.kind === 'capture');
  assert.equal(edits.length, 2);
  assert.deepEqual(edits[0]?.value, {
    name: 'note.edited',
    properties: { client: 'web' },
  });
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
  listen(accountId, 'search_notes', 'ok');
  listen(accountId, 'made_up_tool', 'refused');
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
