import assert from 'node:assert/strict';
import test from 'node:test';
import { moveToTrashLabel } from './note-menu.ts';
import { actionIconNames } from './palette-items.ts';
import {
  selectionLabel,
  treeActionAllowed,
  treeMenu,
  treeRowControls,
  waitsForList,
} from './tree-actions.ts';

const noteTarget = {
  kind: 'note',
  fileId: 'n1',
  path: 'Work/Plan.md',
} as const;
const folderTarget = { kind: 'folder', path: 'Work/Reports' } as const;

await test('a folder waits for the complete list before its notes move', () => {
  for (const action of [
    'rename',
    'move',
    'move-to-trash',
    'export-folder',
  ] as const) {
    assert.ok(waitsForList(action, [noteTarget, folderTarget], false));
    assert.equal(waitsForList(action, [noteTarget], false), false);
    assert.equal(waitsForList(action, [folderTarget], true), false);
  }
  assert.equal(waitsForList('new-note', [folderTarget], false), false);
});

await test('the menu of a note row holds more than one row', () => {
  // Issue 255: the menu of a note row had one item.
  const menu = treeMenu([noteTarget], false);
  assert.equal(menu.label, 'Actions for the note Plan');
  assert.deepEqual(
    menu.rows.map((row) => row.label),
    [
      'Open',
      'Version history',
      'Add to favourites',
      'Rename',
      'Move to folder',
      'Make a copy',
      'Publish',
      'Copy link',
      'Export as Markdown',
    ],
  );
  assert.deepEqual(
    menu.pinned.map((row) => row.label),
    [moveToTrashLabel],
  );
});

await test('the menu of a folder row names the folder and its actions', () => {
  const menu = treeMenu([folderTarget], false);
  assert.equal(menu.label, 'Actions for the folder Reports');
  assert.deepEqual(
    menu.rows.map((row) => row.id),
    [
      'new-note',
      'new-folder',
      'favourite',
      'rename',
      'move',
      'publish',
      'app-access',
      'export-folder',
    ],
  );
  assert.deepEqual(
    menu.pinned.map((row) => row.label),
    [moveToTrashLabel],
  );
});

await test('a selection of several rows offers the actions every row shares', () => {
  const menu = treeMenu([noteTarget, folderTarget], false);
  assert.equal(menu.label, 'Actions for 2 items');
  assert.deepEqual(
    menu.rows.map((row) => row.label),
    ['Add to favourites', 'Move to folder'],
  );
  assert.deepEqual(
    menu.pinned.map((row) => row.label),
    [moveToTrashLabel],
  );
});

await test('every row names a glyph and one term in sentence case', () => {
  for (const menu of [
    treeMenu([noteTarget], false),
    treeMenu([folderTarget], false),
    treeMenu([noteTarget, folderTarget], false),
  ])
    for (const row of [...menu.rows, ...menu.pinned]) {
      assert.ok(actionIconNames.includes(row.icon), row.id);
      assert.match(row.label, /^[A-Z][a-z]/u);
      assert.ok(!row.label.startsWith('Delete'), row.label);
    }
});

await test('a selection names its count with the whole phrase', () => {
  assert.equal(selectionLabel(1), '1 item selected');
  assert.equal(selectionLabel(3), '3 items selected');
});

await test('a touch screen reader reaches the menu and the chevron of a row', () => {
  // The review of the merged branch: the action button and the chevron were
  // hidden from assistive software, so VoiceOver and TalkBack could not
  // rename, move or trash a folder, nor close one.
  const folder = treeRowControls({
    kind: 'folder',
    name: 'Work',
    expanded: true,
  });
  assert.deepEqual(folder, {
    label: 'Work',
    toggle: 'Collapse folder Work',
    actions: 'Actions for the folder Work',
  });
  assert.equal(
    treeRowControls({ kind: 'folder', name: 'Work' }).toggle,
    'Expand folder Work',
  );
  assert.equal(
    treeRowControls({ kind: 'folder', name: 'Work', notes: 12 }).label,
    'Work, 12 notes',
  );
  const note = treeRowControls({ kind: 'note', name: 'Plan', local: true });
  assert.equal(note.toggle, null);
  assert.equal(
    note.actions,
    treeMenu([{ kind: 'note', fileId: 'n', path: 'Plan.md' }], false).label,
  );
  assert.equal(note.label, 'Plan, on this device only');
  assert.equal(
    folder.actions,
    treeMenu([{ kind: 'folder', path: 'Work' }], false).label,
  );
});

await test('the role decides which rows of the menu a person gets', () => {
  const allowed = (access: Parameters<typeof treeActionAllowed>[1]) => {
    const { rows, pinned } = treeMenu([noteTarget], false);
    return [...rows, ...pinned]
      .map((row) => row.id)
      .filter((id) => treeActionAllowed(id, access));
  };
  assert.deepEqual(allowed({ readOnly: true, canPublish: false }), [
    'open',
    'history',
    'favourite',
  ]);
  assert.equal(
    treeActionAllowed('export-folder', { readOnly: true, canPublish: false }),
    true,
  );
  const editor = allowed({ readOnly: false, canPublish: false });
  assert.equal(editor.includes('publish'), false);
  assert.equal(editor.includes('move-to-trash'), true);
  assert.equal(
    allowed({ readOnly: false, canPublish: true }).includes('publish'),
    true,
  );
});
