import assert from 'node:assert/strict';
import test, { type TestContext } from 'node:test';
import { Window } from 'happy-dom';
import { act, createElement } from 'react';
import type { LocalStore } from '@tidynotebook/sync';
import type { DragItem } from '../../lib/folder-moves.ts';
import type { NoteSummary } from '../../lib/note-list.ts';

const page = new Window({ url: 'https://notes.example.test/' });
for (const [name, value] of Object.entries({
  window: page,
  document: page.document,
  HTMLElement: page.HTMLElement,
  HTMLInputElement: page.HTMLInputElement,
  Element: page.Element,
  Node: page.Node,
  ResizeObserver: page.ResizeObserver,
  MutationObserver: page.MutationObserver,
  localStorage: page.localStorage,
  getComputedStyle: page.getComputedStyle.bind(page),
  requestAnimationFrame: page.requestAnimationFrame.bind(page),
  cancelAnimationFrame: page.cancelAnimationFrame.bind(page),
  IS_REACT_ACT_ENVIRONMENT: true,
}))
  Object.defineProperty(globalThis, name, { value, configurable: true });
const { createRoot } = await import('react-dom/client');
const { loadFolderTree } = await import('./folder-tree-code.ts');
await loadFolderTree();
const { MoveItemsDialog } = await import('./folder-dialogs.tsx');

const isStore = (store: unknown): store is LocalStore =>
  typeof store === 'object' && store !== null && 'moveFiles' in store;

const noteAt = (path: string): NoteSummary => ({
  fileId: 'plan',
  path,
  createdAt: '',
  updatedAt: '',
  localOnly: false,
  unsent: false,
});

/** The open dialog over one note, whose rows follow the note as on a page. */
async function openDialog(
  t: TestContext,
  start: string,
  itemsAt: (path: string) => readonly DragItem[],
) {
  let path = start;
  let closed = false;
  let write: Promise<void> | null = null;
  const fake: unknown = {
    readWorkspaceFiles: async () => ({
      files: [{ fileId: 'plan', path, kind: 'note', deleted: false }],
      heldPaths: [],
    }),
    moveFiles: async (
      _account: string,
      _area: string,
      moves: readonly { readonly toPath: string }[],
    ) => {
      await write;
      path = moves[0]?.toPath ?? path;
      return moves;
    },
  };
  assert.ok(isStore(fake));
  const store = fake;
  const host = document.createElement('div');
  document.body.append(host);
  const root = createRoot(host);
  t.after(() => act(async () => root.unmount()));
  const render = () =>
    act(async () =>
      root.render(
        createElement(MoveItemsDialog, {
          open: true,
          onClose: () => {
            closed = true;
          },
          store,
          accountId: 'me',
          workspaceId: 'area',
          area: { notes: [noteAt(path)], namesInUse: [noteAt(path)] },
          folders: ['A', 'B', 'C'],
          emptyFolders: [],
          items: itemsAt(path),
          onFolderMoved: () => {},
        }),
      ),
    );
  await render();
  return {
    path: () => path,
    closed: () => closed,
    /** The next write waits until the answer is called. */
    holdWrite: () => {
      const { promise, resolve } = Promise.withResolvers<void>();
      write = promise;
      return () => act(async () => resolve());
    },
    unmount: () => act(async () => root.render(null)),
    text: () => document.body.textContent,
    movedElsewhere: async (next: string) => {
      path = next;
      await render();
    },
    moveTo: (folder: string) =>
      act(async () => {
        const row = [
          ...document.body.querySelectorAll<HTMLElement>('[role="treeitem"]'),
        ].find((item) => item.textContent.trim().startsWith(folder));
        assert.ok(row);
        row.click();
      }),
    press: () =>
      act(async () => {
        const button = document.body.querySelector<HTMLButtonElement>(
          'button[type="submit"]',
        );
        assert.ok(button);
        button.click();
      }),
  };
}

await test('the move of another device while the dialog is open stays, and the dialog says so', async (t) => {
  const dialog = await openDialog(t, 'A/Plan.md', (path) => [
    { kind: 'note', fileId: 'plan', path },
  ]);
  await dialog.movedElsewhere('C/Plan.md');
  await dialog.moveTo('B');
  await dialog.press();
  assert.equal(dialog.path(), 'C/Plan.md');
  assert.match(dialog.text(), /Plan is now at C\/Plan, so nothing changed\./);
  assert.ok(!dialog.closed());
  await dialog.press();
  assert.equal(dialog.path(), 'B/Plan.md');
  assert.ok(dialog.closed());
});

await test('a folder that another device renamed does not move, and the dialog says so', async (t) => {
  const dialog = await openDialog(t, 'A/Plan.md', () => [
    { kind: 'folder', folder: 'A' },
  ]);
  await dialog.movedElsewhere('C/Plan.md');
  await dialog.moveTo('B');
  await dialog.press();
  assert.match(
    dialog.text(),
    /The folder A is not there now, so nothing changed\./,
  );
  assert.ok(!dialog.closed());
});

await test('a move that ends after its dialog closed does not close the next dialog', async (t) => {
  const dialog = await openDialog(t, 'A/Plan.md', (path) => [
    { kind: 'note', fileId: 'plan', path },
  ]);
  const end = dialog.holdWrite();
  await dialog.moveTo('B');
  await dialog.press();
  await dialog.unmount();
  await end();
  assert.equal(dialog.path(), 'B/Plan.md');
  assert.ok(!dialog.closed());
});
