import assert from 'node:assert/strict';
import { syncBuiltinESMExports } from 'node:module';
import process from 'node:process';
import test, { mock } from 'node:test';
import workerThreads from 'node:worker_threads';
import { stackText, startStallWatch } from './stall-watch.ts';

await test('the stack names functions and places and no more than 20', () => {
  const frame = {
    functionName: 'work',
    location: { scriptId: '7', lineNumber: 41 },
  };
  const scripts = new Map([['7', 'file:///app/server/dist/jobs/work.js']]);
  assert.equal(
    stackText(
      [frame, { functionName: '', location: { scriptId: '8', lineNumber: 0 } }],
      scripts,
    ),
    'work (dist/jobs/work.js:42) < anonymous (:1)',
  );
  const deep = Array.from({ length: 30 }, () => frame);
  assert.equal(stackText(deep, scripts).split(' < ').length, 20);
});

await test('a watch that cannot start stops no server', () => {
  mock.method(workerThreads, 'Worker', function () {
    throw new Error('ERR_WORKER_INIT_FAILED');
  });
  const lines = mock.method(process.stderr, 'write', () => true);
  syncBuiltinESMExports();
  try {
    startStallWatch({ limitMs: 0, silent: true });
    assert.equal(lines.mock.callCount(), 1);
  } finally {
    mock.restoreAll();
    syncBuiltinESMExports();
  }
});
