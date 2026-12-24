import assert from 'node:assert/strict';
import test from 'node:test';
import { blocksInput } from './open-note.ts';

await test('each reason to stop the input stops it alone', () => {
  const open = { readOnly: false, updating: false, frozen: false };
  assert.equal(blocksInput(open), false);
  assert.equal(blocksInput({ ...open, readOnly: true }), true);
  assert.equal(blocksInput({ ...open, updating: true }), true);
  assert.equal(blocksInput({ ...open, frozen: true }), true);
});
