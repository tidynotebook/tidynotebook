import assert from 'node:assert/strict';
import test from 'node:test';
import { stackText } from './stall-watch.ts';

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
