import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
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

await test('a watch that cannot start stops no server, at the start and after a stall', () => {
  const watches: EventEmitter[] = [];
  let refused = true;
  mock.method(workerThreads, 'Worker', function () {
    if (refused) throw new Error('ERR_WORKER_INIT_FAILED');
    const watch = Object.assign(new EventEmitter(), { unref: () => {} });
    watches.push(watch);
    return watch;
  });
  const lines = mock.method(process.stderr, 'write', () => true);
  syncBuiltinESMExports();
  try {
    startStallWatch({ limitMs: 0, silent: true });
    assert.equal(lines.mock.callCount(), 1);
    refused = false;
    startStallWatch({ limitMs: 0, silent: true });
    watches[0]?.emit('exit', 0);
    assert.equal(watches.length, 2);
    refused = true;
    watches[1]?.emit('exit', 0);
    assert.equal(lines.mock.callCount(), 2);
  } finally {
    mock.restoreAll();
    syncBuiltinESMExports();
  }
});
