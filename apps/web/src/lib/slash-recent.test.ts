import assert from 'node:assert/strict';
import test from 'node:test';
import { parseSlashRecent, withSlashChoice } from './slash-recent.ts';

await test('the newest choice stands first and only one time', () => {
  const stored = ['table', 'divider', 'table'].reduce<string | null>(
    withSlashChoice,
    null,
  );
  assert.deepEqual(parseSlashRecent(stored), ['table', 'divider']);
});

await test('the list stays short and drops what it did not write', () => {
  const many = Array.from({ length: 20 }, (_, index) => `row-${String(index)}`);
  const stored = many.reduce<string | null>(withSlashChoice, null);
  assert.equal(parseSlashRecent(stored).length, 8);
  assert.deepEqual(parseSlashRecent('{"a":1},table'), ['table']);
  assert.deepEqual(parseSlashRecent(null), []);
});
