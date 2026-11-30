import assert from 'node:assert/strict';
import test from 'node:test';
import {
  notificationWorkerPassword,
  notificationWorkerUrl,
} from './notification-worker-role.ts';

await test('the worker replaces query credentials and preserves connection settings', () => {
  const url = new URL(
    notificationWorkerUrl(
      'postgres://example/db?user=runtime&password=test%2Bvalue&sslmode=require',
    ),
  );
  assert.equal(url.username, 'notesapp_worker');
  assert.equal(url.password, notificationWorkerPassword('test+value'));
  assert.equal(url.search, '?sslmode=require');
});
