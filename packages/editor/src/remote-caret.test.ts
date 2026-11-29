import assert from 'node:assert/strict';
import test from 'node:test';
import { remoteLabelShift } from './remote-caret.ts';

const clip = { left: 50, right: 390 };

await test('remote labels move inside either edge of the scroll area', () => {
  assert.equal(remoteLabelShift({ left: 365, right: 442 }, clip, 0), -52);
  assert.equal(remoteLabelShift({ left: 32, right: 103 }, clip, 0), 18);
  assert.equal(remoteLabelShift({ left: 60, right: 137 }, clip, 0), 0);
});

await test('remote labels use the same position on the next paint', () => {
  assert.equal(remoteLabelShift({ left: 313, right: 390 }, clip, -52), -52);
  assert.equal(remoteLabelShift({ left: 204, right: 281 }, clip, -52), 0);
});
