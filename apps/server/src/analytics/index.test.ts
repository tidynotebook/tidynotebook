import assert from 'node:assert/strict';
import test from 'node:test';
import { defaultAnalyticsPolicy } from '@tidynotebook/core';
import type { Logger } from '@tidynotebook/logging';
import { createAnalytics } from './index.ts';

const accountId = '00000000-0000-4000-8000-000000000001';
const quiet: Logger = { bind: () => quiet, emit: () => undefined };

async function sentBodies(appVersion?: string | null): Promise<unknown[]> {
  const bodies: unknown[] = [];
  const analytics = createAnalytics(
    {
      sink: 'posthog',
      policy: defaultAnalyticsPolicy,
      idKey: 'index-test-pseudonym-key-0123456789abcdef',
      projectKey: 'phc_test',
      environment: 'production',
    },
    {
      allowed: (ids) =>
        Promise.resolve(
          new Map(ids.map((id) => [id, { since: null, period: 'p' }])),
        ),
      logger: quiet,
      post: (_url, body) => {
        bodies.push(JSON.parse(body));
        return Promise.resolve(200);
      },
      ...(appVersion === undefined ? {} : { appVersion }),
    },
  );
  analytics.capture({ accountId }, 'account.signed_in', {});
  await analytics.close(1000);
  return bodies;
}

function firstProperties(bodies: unknown[]): Record<string, unknown> {
  const [body] = bodies;
  assert.ok(typeof body === 'object' && body !== null && 'batch' in body);
  const batch: unknown = body.batch;
  assert.ok(Array.isArray(batch));
  const event: unknown = batch.at(0);
  assert.ok(typeof event === 'object' && event !== null);
  assert.ok('properties' in event);
  const { properties } = event;
  assert.ok(typeof properties === 'object' && properties !== null);
  return { ...properties };
}

await test('each event names the build commit of the server as its app version', async () => {
  const commit = 'a'.repeat(40);
  const properties = firstProperties(await sentBodies(commit));
  assert.equal(properties['app_version'], commit);
  assert.equal(properties['environment'], 'production');
});

await test('a server without a build commit sends no app version', async () => {
  const properties = firstProperties(await sentBodies(null));
  assert.equal('app_version' in properties, false);
});

await test('a switch of the operator drops the events that wait and the new ones', async () => {
  const bodies: string[] = [];
  let off = false;
  const analytics = createAnalytics(
    {
      sink: 'posthog',
      policy: defaultAnalyticsPolicy,
      idKey: 'index-test-pseudonym-key-0123456789abcdef',
      projectKey: 'phc_test',
      environment: 'production',
    },
    {
      allowed: (ids) =>
        Promise.resolve(
          new Map(ids.map((id) => [id, { since: null, period: 'p' }])),
        ),
      logger: quiet,
      switchedOff: () => off,
      post: (_url, body) => {
        bodies.push(body);
        return Promise.resolve(200);
      },
    },
  );
  analytics.capture({ accountId }, 'account.signed_in', {});
  off = true;
  analytics.markActive({ accountId }, 'web');
  assert.equal(analytics.policy, null);
  await analytics.flush();
  assert.equal(bodies.length, 0);
  off = false;
  analytics.markActive({ accountId }, 'web');
  assert.equal(analytics.policy, defaultAnalyticsPolicy);
  await analytics.close(1000);
  assert.equal(bodies.length, 1);
  assert.match(bodies[0] ?? '', /account\.active/);
  assert.doesNotMatch(bodies[0] ?? '', /account\.signed_in/);
});
