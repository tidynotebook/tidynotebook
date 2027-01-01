import assert from 'node:assert/strict';
import test from 'node:test';
import { runningLine } from './running-line.ts';

await test('an upload with no answer yet gives its size and no percent', () => {
  const line = runningLine({ phase: 'send', done: 0, total: 9_800_000 });
  assert.equal(line.percent, null);
  assert.match(line.text, /^Sending 9\.8 MB\./);
});

await test('an upload in parts gives its percent after the first one', () => {
  assert.deepEqual(
    runningLine({ phase: 'send', done: 50_000_000, total: 120_000_000 }),
    { text: 'Sending the files: 41%', percent: 41 },
  );
});
