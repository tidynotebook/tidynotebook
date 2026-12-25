import assert from 'node:assert/strict';
import test from 'node:test';
import { recentFolders, withRecentFolder } from './recent-folders.ts';

const folders = Array.from({ length: 9 }, (_, index) => `F${index}`);
const allows = () => false;

await test('the last target comes first, one time', () => {
  assert.deepEqual(withRecentFolder(['A', 'B'], 'B'), ['B', 'A']);
  assert.deepEqual(withRecentFolder(['A'], ''), ['A']);
  assert.equal(withRecentFolder(folders, 'New').length, 8);
});

await test('three folders show, without one that is gone or refused', () => {
  const recent = ['Gone', 'F1', 'F2', 'F3', 'F4'];
  assert.deepEqual(recentFolders(recent, folders, allows), ['F1', 'F2', 'F3']);
  assert.deepEqual(
    recentFolders(recent, folders, (folder) => folder === 'F1'),
    ['F2', 'F3', 'F4'],
  );
});

await test('a short tree has no recent folders', () => {
  assert.deepEqual(recentFolders(['F1'], folders.slice(1), allows), []);
});
