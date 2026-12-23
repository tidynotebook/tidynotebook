import assert from 'node:assert/strict';
import test from 'node:test';
import { shutDown, type RunningParts } from './shutdown.ts';

function partsThatRecord(steps: string[], failing?: string): RunningParts {
  const step = (name: string) => () => {
    steps.push(name);
    return name === failing
      ? Promise.reject(new Error(name))
      : Promise.resolve();
  };
  const now = (name: string) => () => {
    steps.push(name);
  };
  return {
    stores: {
      identity: { close: step('identity') },
      coordination: { close: step('coordination') },
      content: { close: step('content') },
      attachments: { close: step('attachments') },
      objects: { close: now('objects') },
      notificationWork: { close: step('notification work') },
      switched: { close: now('switches') },
    },
    access: {
      consentWatch: { close: now('consent watch') },
      analytics: { close: step('analytics') },
      auth: { close: step('auth') },
      authPool: { end: step('auth pool') },
    },
    realtime: { close: step('realtime') },
    mailGate: { close: step('mail counts') },
    maintenance: { stop: step('maintenance') },
    usageWrites: { stop: step('last usage write') },
    reminders: { stop: step('reminders') },
  };
}

await test('work stops before the stores that it uses close', async () => {
  const steps: string[] = [];
  await shutDown(partsThatRecord(steps));
  assert.deepEqual(steps, [
    'consent watch',
    'switches',
    'maintenance',
    'realtime',
    'reminders',
    'notification work',
    'analytics',
    'auth',
    'auth pool',
    'attachments',
    'objects',
    'content',
    'last usage write',
    'mail counts',
    'coordination',
    'identity',
  ]);
});

await test('a failed step still writes the last usage and closes its store', async () => {
  const steps: string[] = [];
  await assert.rejects(shutDown(partsThatRecord(steps, 'auth')), /auth/);
  assert.deepEqual(steps.slice(-5), [
    'auth',
    'last usage write',
    'mail counts',
    'coordination',
    'identity',
  ]);
});
