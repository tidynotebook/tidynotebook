/**
 * The sidebar has one row of icon actions and no rows below it (issue 517).
 *
 * The row is New note, New folder, Sort notes and Expand or Collapse all
 * folders. Each one is a compact ghost control, so it keeps the 44 px touch
 * target, a name and a tooltip. No sidebar control makes a note from a
 * template: the command palette inserts one into the open note. The Today's
 * note row is gone from the sidebar: the calendar view and Search open
 * today's note. The writing tips are gone with their code, so an
 * old stored dismissal is a key that nothing reads.
 */
import assert from 'node:assert/strict';
import test from 'node:test';
import { access, readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(fileURLToPath(import.meta.url), '../../..');
const web = resolve(root, 'apps/web/src');
const shell = await readFile(resolve(web, 'shell/shell.tsx'), 'utf8');
const notesHome = await readFile(
  resolve(web, 'features/notes/notes-home.tsx'),
  'utf8',
);

/** The source of the icon row: from New note to the end of its flex row. */
function iconRow(): string {
  const start = shell.indexOf("? 'New note'");
  const end = shell.indexOf('</div>', start);
  assert.ok(start > 0 && end > start, 'The sidebar has its icon row.');
  return shell.slice(start, end);
}

await test('the sidebar row is New note, New folder, Sort and Expand', () => {
  const row = iconRow();
  const order = [
    ': `New note in ${selectedFolder}`',
    'label="New folder"',
    'label="Sort notes"',
    'label={folderExpansionLabels[expansion]}',
  ].map((part) => row.indexOf(part));
  for (const at of order) assert.ok(at >= 0);
  assert.deepEqual(
    order,
    [...order].sort((a, b) => a - b),
  );
});

await test('the sidebar has no template action and no Today note row', () => {
  assert.ok(!shell.includes('Use template'));
  assert.ok(!shell.includes('New note from template'));
  assert.ok(!shell.includes('onFromTemplate'));
  assert.ok(!shell.includes("<span>Today's note</span>"));
});

await test('the writing tips are removed with their stored key', async () => {
  assert.ok(!notesHome.includes('WritingStart'));
  assert.ok(!notesHome.includes('writing-tips'));
  for (const path of [
    'features/notes/writing-start.tsx',
    'lib/writing-tips.ts',
  ])
    await assert.rejects(access(resolve(web, path)));
});

await test('the New note from template dialog is removed with its code', async () => {
  for (const path of [
    'features/templates/new-from-template.tsx',
    'features/templates/new-from-template-dialog.tsx',
    'features/templates/template-choices.tsx',
  ])
    await assert.rejects(access(resolve(web, path)));
});
