import assert from 'node:assert/strict';
import test, { type TestContext } from 'node:test';
import { Window } from 'happy-dom';
import { act, createElement, type ReactNode } from 'react';
import type {
  ChosenMoves,
  MoveResult,
} from '../features/folders/apply-moves.ts';
import { tellFolderMoved } from '../features/folders/move-signal.ts';
import type { RenameTarget } from '../lib/tree-rename.ts';
import { useFiles } from './files-context.ts';
import { useTreeRename } from './use-tree-rename.ts';

const page = new Window({ url: 'https://notes.example.test/' });
for (const [name, value] of Object.entries({
  window: page,
  document: page.document,
  IS_REACT_ACT_ENVIRONMENT: true,
}))
  Object.defineProperty(globalThis, name, { value, configurable: true });
const { createRoot } = await import('react-dom/client');

const noteAt = (path: string) => ({
  fileId: 'plan',
  path,
  createdAt: '',
  updatedAt: '',
  localOnly: false,
  unsent: false,
});

/** The rename of a tree with one note. Each write waits for its `end`. */
async function openRenames(t: TestContext, start: string) {
  let path = start;
  let knownFolders: readonly string[] = ['Ideas'];
  let heldFolder: string | null = null;
  let message: string | null = null;
  const writes: {
    readonly chosen: Omit<ChosenMoves, 'emptyFolders'>;
    readonly end: (done: MoveResult) => void;
  }[] = [];
  let rename: ReturnType<typeof useTreeRename> | null = null;
  const holdFolder = (folder: string | null) => {
    heldFolder = folder;
  };
  function Tree(): ReactNode {
    const note = noteAt(path);
    rename = useTreeRename({
      files: { ...useFiles(), notes: [note], namesInUse: [note] },
      knownFolders,
      write: (chosen) =>
        new Promise((end) => {
          writes.push({ chosen, end });
        }),
      folderMoved: () => {},
      holdFolder,
      say: (problem) => {
        message = problem;
      },
      focusRow: () => {},
      focusWhenShown: () => {},
    });
    return null;
  }
  const root = createRoot(document.createElement('div'));
  t.after(() => act(async () => root.unmount()));
  const render = () => act(async () => root.render(createElement(Tree)));
  await render();
  const current = () => {
    assert.ok(rename);
    return rename;
  };
  return {
    field: () => current().field,
    held: () => heldFolder,
    message: () => message,
    moves: () =>
      writes.map(({ chosen }) => chosen.moves.map(({ toPath }) => toPath)),
    start: (key: string, target: RenameTarget) =>
      act(async () => current().start(key, target)),
    type: (value: string, then: 'enter' | 'blur') =>
      act(async () => {
        current().send({ kind: 'type', value });
        current().send({ kind: then });
      }),
    end: (index: number, problem: string | null = null) =>
      act(async () =>
        writes[index]?.end({
          problem,
          folders: problem === null ? writes[index].chosen.folders : [],
        }),
      ),
    change: async (next: string, folders: readonly string[]) => {
      path = next;
      knownFolders = folders;
      await render();
    },
  };
}

await test('the end of one rename does not close the next field of the same row', async (t) => {
  const tree = await openRenames(t, 'Plan.md');
  const target = { kind: 'note', fileId: 'plan', path: 'Plan.md' } as const;
  await tree.start('note:plan', target);
  await tree.type('One', 'blur');
  await tree.start('note:plan', target);
  await tree.type('Two', 'enter');
  await tree.end(0);
  assert.equal(tree.field()?.value, 'Two');
  await tree.end(1, 'Two did not move. Try again.');
  assert.equal(tree.field()?.phase, 'editing');
  assert.equal(tree.field()?.value, 'Two');
  assert.deepEqual(tree.moves(), [['One.md'], ['Two.md']]);
});

await test('a folder that another device renamed keeps its field, its words and its row', async (t) => {
  const tree = await openRenames(t, 'Ideas/Plan.md');
  await tree.start('folder:Ideas', { kind: 'folder', path: 'Ideas' });
  await tree.change('Thoughts/Plan.md', ['Thoughts']);
  assert.equal(tree.held(), 'Ideas');
  await tree.type('My ideas', 'enter');
  await tree.end(0, 'The folder Ideas is not there now, so nothing changed.');
  assert.equal(
    tree.message(),
    'The folder Ideas is not there now, so nothing changed.',
  );
  assert.equal(tree.field()?.value, 'My ideas');
  assert.equal(tree.field()?.phase, 'editing');
  assert.equal(tree.held(), 'Ideas');
});

await test('the next field of a folder follows the rename that this person started before', async (t) => {
  const tree = await openRenames(t, 'Ideas/Plan.md');
  const target = { kind: 'folder', path: 'Ideas' } as const;
  await tree.start('folder:Ideas', target);
  await tree.type('Thoughts', 'blur');
  await tree.start('folder:Ideas', target);
  await tree.change('Thoughts/Plan.md', ['Thoughts']);
  await act(async () =>
    tellFolderMoved({
      workspaceId: 'area',
      folder: { from: 'Ideas', to: 'Thoughts' },
    }),
  );
  await tree.end(0);
  await tree.type('My ideas', 'enter');
  assert.deepEqual(tree.moves(), [['Thoughts/Plan.md'], ['My ideas/Plan.md']]);
  await tree.end(1);
  assert.equal(tree.field(), null);
  assert.equal(tree.held(), null);
});
