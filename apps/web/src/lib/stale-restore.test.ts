import assert from 'node:assert/strict';
import test from 'node:test';
import { isStaleRestore, staleRestoreMessage } from './stale-restore.ts';

await test('a newer version asks for a second press and promises no retry', () => {
  assert.match(staleRestoreMessage, /select Restore again/);
  assert.doesNotMatch(staleRestoreMessage, /retries/);
});

await test('only a newer version makes a restore stale', () => {
  assert.ok(isStaleRestore({ code: 'stale_head', status: 412 }));
  assert.ok(!isStaleRestore({ code: 'internal_error' }));
  assert.ok(!isStaleRestore(undefined));
});
