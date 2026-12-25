import assert from 'node:assert/strict';
import test from 'node:test';
import { buildNoteTree, type NoteSummary } from './note-list.ts';
import type { TreeAction, TreeTarget } from './tree-actions.ts';
import {
  keyAfterWrite,
  nameWriteOf,
  shownNameWrites,
  waitsForName,
  withoutNewPlaces,
  writtenName,
} from './tree-name-writes.ts';
import { folderRowKey, noteRowKey } from './tree-rows.ts';

const listOf = (...paths: readonly string[]): readonly NoteSummary[] =>
  paths.map((path, index) => ({
    fileId: `note-${String(index)}`,
    path,
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
    localOnly: false,
    unsent: false,
  }));
const before = listOf('Work/Large/A.md', 'Work/Large/In/B.md', 'Work/C.md');
const after = listOf('Work/Huge/A.md', 'Work/Huge/In/B.md', 'Work/C.md');
const moves = after
  .slice(0, 2)
  .map(({ fileId, path }) => ({ fileId, toPath: path }));

function folderWrite() {
  const write = nameWriteOf(
    { kind: 'folder', path: 'Work/Large' },
    moves,
    'Work/Huge',
    before,
  );
  assert.ok(write);
  return write;
}

await test('a renamed folder shows the new name until the list has it', () => {
  const writes = [folderWrite()];
  assert.equal(shownNameWrites(writes, before), writes);
  assert.equal(writtenName(writes, folderRowKey('Work/Large')), 'Huge');
  assert.equal(writtenName(writes, folderRowKey('Work')), undefined);
  const [moved] = after;
  assert.ok(moved);
  const some = shownNameWrites(writes, [moved, ...before.slice(1)]);
  assert.equal(writtenName(some, folderRowKey('Work/Large')), 'Huge');
  // Another device can give a note its old path back.
  const back = [...before.slice(0, 1), ...after.slice(1)];
  assert.deepEqual(shownNameWrites(some, back), []);
  assert.deepEqual(shownNameWrites(writes, after), []);
});

await test('a renamed note shows its name without the file ending', () => {
  const write = nameWriteOf(
    { kind: 'note', fileId: 'note-2', path: 'Work/C.md' },
    [{ fileId: 'note-2', toPath: 'Work/Plan.md' }],
    null,
    before,
  );
  assert.ok(write);
  assert.equal(writtenName([write], noteRowKey('note-2')), 'Plan');
  assert.equal(keyAfterWrite([write], noteRowKey('note-2')), undefined);
});

await test('the focus follows a renamed folder and each folder in it', () => {
  const writes = [folderWrite()];
  const after = (path: string) => keyAfterWrite(writes, folderRowKey(path));
  assert.equal(after('Work/Large'), folderRowKey('Work/Huge'));
  assert.equal(after('Work/Large/In'), folderRowKey('Work/Huge/In'));
  assert.equal(after('Work/Larger'), undefined);
});

await test('a change of a row waits while a rename changes its path', () => {
  const writes = [folderWrite()];
  const folder = (path: string): TreeTarget => ({ kind: 'folder', path });
  const note = (fileId: string, path: string): TreeTarget => ({
    kind: 'note',
    fileId,
    path,
  });
  const waits = (target: TreeTarget, action: TreeAction = 'rename') =>
    waitsForName(writes, action, [target]);
  assert.ok(waits(folder('Work/Large')));
  assert.ok(waits(folder('Work/Large/In'), 'new-note'));
  assert.ok(waits(folder('Work'), 'move'));
  assert.ok(waits(note('note-1', 'Work/Large/In/B.md'), 'move-to-trash'));
  assert.ok(!waits(note('note-1', 'Work/Large/In/B.md'), 'open'));
  assert.ok(!waits(note('note-2', 'Work/C.md')));
  assert.ok(!waits(folder('Work/Larger')));
  assert.ok(!waitsForName([], 'rename', [folder('Work/Large')]));
});

await test('an empty folder that followed the rename does not show it two times', () => {
  const nodes = buildNoteTree(before, ['Work/Huge/Empty', 'Other']);
  const paths = (level: typeof nodes): readonly string[] =>
    level.flatMap((node) =>
      node.kind === 'note' ? [] : [node.fullPath, ...paths(node.children)],
    );
  assert.ok(paths(nodes).includes('Work/Huge/Empty'));
  assert.deepEqual(
    [...paths(withoutNewPlaces(nodes, [folderWrite()]))].sort(),
    ['Other', 'Work', 'Work/Large', 'Work/Large/In'],
  );
  assert.equal(withoutNewPlaces(nodes, []), nodes);
});
