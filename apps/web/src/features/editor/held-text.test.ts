import assert from 'node:assert/strict';
import test from 'node:test';
import { blockBreakAfter } from './held-text.ts';

await test('added text starts a block of its own', () => {
  for (const [note, expected] of [
    ['', ''],
    ['\n', ''],
    ['words', '\n\n'],
    ['words\n', '\n'],
    ['words\n\n', ''],
  ] as const)
    assert.equal(blockBreakAfter(note), expected);
});
