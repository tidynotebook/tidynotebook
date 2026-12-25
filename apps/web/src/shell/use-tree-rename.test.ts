import assert from 'node:assert/strict';
import test from 'node:test';
import { Window } from 'happy-dom';
import { act, createElement, type ReactNode } from 'react';
import { folderRowKey } from '../lib/tree-rows.ts';
import { useFiles, type FilesValue } from './files-context.ts';
import { useNameWrites } from './use-name-writes.ts';
import { useTreeRename } from './use-tree-rename.ts';

const page = new Window();
for (const [name, value] of Object.entries({
  window: page,
  document: page.document,
  navigator: page.navigator,
  IS_REACT_ACT_ENVIRONMENT: true,
}))
  Object.defineProperty(globalThis, name, { value, configurable: true });
const { createRoot } = await import('react-dom/client');

const listOf = (folder: string): FilesValue['notes'] =>
  ['A', 'B'].map((name) => ({
    fileId: name,
    path: `${folder}/${name}.md`,
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
    localOnly: false,
    unsent: false,
  }));

/** Renames the folder `Large` to `Huge`, with a write that the test ends. */
async function renameFolder() {
  const events: string[] = [];
  let end: (problem: string | null) => void = () => {};
  let rename: ReturnType<typeof useTreeRename> | null = null;
  let shownName = '';
  let message: string | null = null;
  function Tree({ notes }: { readonly notes: FilesValue['notes'] }): ReactNode {
    const files = { ...useFiles(), notes, namesInUse: notes };
    const names = useNameWrites(notes, []);
    shownName = names.nameOf({ key: folderRowKey('Large'), name: 'Large' });
    rename = useTreeRename({
      files,
      knownFolders: ['Large'],
      names,
      write: (moves) => {
        events.push(`write ${String(moves.length)}`);
        return new Promise((resolve) => (end = resolve));
      },
      folderMoved: (from, to) => events.push(`moved ${from} ${to}`),
      say: (problem) => {
        message = problem;
        if (problem !== null) events.push(`say ${problem}`);
      },
      focusRow: (key) => events.push(`focus ${key}`),
      focusWhenShown: (key) => events.push(`focus ${key}`),
    });
    return null;
  }
  const root = createRoot(document.createElement('div'));
  const show = (folder: string) =>
    act(async () =>
      root.render(createElement(Tree, { notes: listOf(folder) })),
    );
  const tree = () => {
    assert.ok(rename);
    return rename;
  };
  const key = folderRowKey('Large');
  await show('Large');
  await act(async () => tree().start(key, { kind: 'folder', path: 'Large' }));
  await act(async () => tree().send({ kind: 'type', value: 'Huge' }));
  await act(async () => tree().send({ kind: 'enter' }));
  return {
    events,
    show,
    end: (problem: string | null) => act(async () => end(problem)),
    state: () => ({ field: tree().field, name: shownName }),
    say: (text: string) => (message = text),
    message: () => message,
  };
}

await test('a folder shows its new name while the write runs', async () => {
  const { events, state, end, show, say, message } = await renameFolder();
  assert.deepEqual(state(), { field: null, name: 'Huge' });
  assert.deepEqual(events, ['focus folder:Large', 'write 2']);
  say('The new name is not saved yet.');
  await end(null);
  assert.equal(message(), null);
  assert.deepEqual(events.slice(2), ['moved Large Huge']);
  assert.equal(state().name, 'Huge');
  await show('Huge');
  await show('Large');
  assert.equal(state().name, 'Large');
});

await test('a write that fails gives the old name back and says why', async () => {
  const { events, state, end } = await renameFolder();
  await end('2 notes did not move. Try again.');
  assert.deepEqual(state(), { field: null, name: 'Large' });
  assert.deepEqual(events.slice(2), ['say 2 notes did not move. Try again.']);
});
