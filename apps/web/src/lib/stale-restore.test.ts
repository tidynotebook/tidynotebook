import assert from 'node:assert/strict';
import test from 'node:test';
import { staleRestoreMessage } from './stale-restore.ts';

await test('a newer version asks for a second press and promises no retry', () => {
  const message = staleRestoreMessage({ code: 'stale_head', status: 412 });
  assert.match(message ?? '', /select Restore again/);
  assert.doesNotMatch(message ?? '', /retries/);
});

await test('another failure keeps its own sentence', () => {
  assert.equal(staleRestoreMessage({ code: 'internal_error' }), null);
  assert.equal(staleRestoreMessage(undefined), null);
});
