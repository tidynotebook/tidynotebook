import assert from 'node:assert/strict';
import test from 'node:test';
import type { NoteSummary } from '../lib/note-list.ts';
import type { TreeTarget } from '../lib/tree-actions.ts';
import { createTreeCommands, type TreeDevice } from './tree-commands.ts';

const note = (fileId: string, path: string): NoteSummary => ({
  fileId,
  path,
  createdAt: '2026-01-01T00:00:00Z',
  updatedAt: '2026-01-01T00:00:00Z',
  localOnly: false,
  unsent: false,
});
const plan: TreeTarget = { kind: 'note', fileId: 'p', path: 'Work/Plan.md' };

function commandsOf(change: Partial<TreeDevice> | null) {
  const log: string[] = [];
  const commands = createTreeCommands({
    device: change && {
      trash: async (items) => {
        log.push('trash ' + items.map((item) => item.fileId).join(' '));
        return { ok: true, deleted: [] };
      },
      move: async () => ({ problem: null, folders: [] }),
      read: async () => 'text',
      copy: async () => 'copy',
      ...change,
    },
    files: {
      notes: [note('p', 'Work/Plan.md'), note('q', 'Work/Old/Notes.md')],
      namesInUse: [],
      emptyFolders: [],
      addEmptyFolder: (folder) => log.push('keep ' + folder),
      removeEmptyFolders: (folder) => log.push('drop ' + folder),
    },
  });
  return { commands, log };
}

await test('a folder leaves the tree only after its notes moved to Trash', async () => {
  const folder: TreeTarget = { kind: 'folder', path: 'Work/Old' };
  const { commands, log } = commandsOf({});
  await commands.trash([folder]);
  assert.deepEqual(log, ['keep Work', 'trash q', 'drop Work/Old']);

  const refused = commandsOf({
    trash: async () => ({
      ok: false,
      deleted: [],
      message: 'The disk is full.',
    }),
  });
  assert.deepEqual(await refused.commands.trash([folder]), {
    problem: 'The disk is full.',
  });
  assert.deepEqual(refused.log, ['keep Work']);
});

await test('an empty folder leaves the tree also without a store', async () => {
  const { commands, log } = commandsOf(null);
  assert.deepEqual(await commands.trash([{ kind: 'folder', path: 'Empty' }]), {
    problem: null,
    items: [],
  });
  assert.deepEqual(log, ['drop Empty']);
});

await test('each command without a store states that nothing changed', async () => {
  const { commands, log } = commandsOf(null);
  const trash = await commands.trash([plan]);
  const copy = await commands.duplicate('p', 'Work/Plan.md');
  for (const problem of [
    trash.problem,
    copy.problem,
    (await commands.rename({ moves: [], folders: [] })).problem,
  ])
    assert.match(problem ?? '', /^Local storage is unavailable/);
  assert.deepEqual(log, []);
});

await test('a copy needs the text of the note on this device', async () => {
  const absent = commandsOf({ read: async () => null }).commands;
  assert.deepEqual(await absent.duplicate('p', 'Work/Plan.md'), {
    problem: 'Plan is not on this device yet. Try again in a moment.',
  });
  const full = commandsOf({
    copy: () => Promise.reject(new Error('The disk is full.')),
  }).commands;
  assert.deepEqual(await full.duplicate('p', 'Work/Plan.md'), {
    problem: 'Plan was not copied on this device. Try again.',
  });
});
