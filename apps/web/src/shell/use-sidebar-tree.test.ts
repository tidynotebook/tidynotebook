import assert from 'node:assert/strict';
import test, { type TestContext } from 'node:test';
import { Window } from 'happy-dom';
import {
  act,
  createElement,
  type DragEvent as ReactDragEvent,
  type ReactNode,
} from 'react';
import type {
  LocalChange,
  LocalFileSummary,
  LocalStore,
} from '@tidynotebook/sync';
import { SessionContext } from '../app/session-context.ts';
import { StoreContext } from '../app/store-context.ts';
import { readCachedAccount } from '../lib/cached-account.ts';
import { noteOrderStorageKey, type NoteOrder } from '../lib/note-order.ts';
import { treeDragMoves } from './tree-drag-moves.ts';
import { useFiles } from './files-context.ts';
import { FilesProvider } from './files.tsx';
import { useOpenFolders } from './use-open-folders.ts';
import { useSidebarTree, type SidebarTree } from './use-sidebar-tree.ts';

const page = new Window({ url: 'https://notes.example.test/' });
for (const [name, value] of Object.entries({
  window: page,
  document: page.document,
  IS_REACT_ACT_ENVIRONMENT: true,
}))
  Object.defineProperty(globalThis, name, { value, configurable: true });
const { createRoot } = await import('react-dom/client');

const isDrag = (event: unknown): event is ReactDragEvent =>
  typeof event === 'object' && event !== null && 'dataTransfer' in event;

const isStore = (store: unknown): store is LocalStore =>
  typeof store === 'object' && store !== null && 'readWorkspaceFiles' in store;

const file = (path: string, updatedAt: string): LocalFileSummary => ({
  fileId: path,
  path,
  kind: 'note',
  deleted: false,
  updatedAt,
  acceptedHeadRevisionId: null,
  localHeadRevisionId: null,
  localOnly: true,
});

/** The tree over two notes that the server does not have, and a save. */
async function openTree(
  t: TestContext,
  order: NoteOrder,
  storage: 'open' | 'opening' | 'failed' = 'open',
) {
  t.mock.method(globalThis, 'fetch', () => Promise.reject(new TypeError()));
  page.localStorage.setItem(noteOrderStorageKey, order);
  page.localStorage.setItem('notesapp.empty-folders:me:area', '["Empty"]');
  let files = [
    file('a.md', '2026-01-01T00:00:00Z'),
    file('b.md', '2026-01-02T00:00:00Z'),
  ];
  const listeners = new Set<(change: LocalChange) => void>();
  const moved: unknown[] = [];
  const fake: unknown = {
    subscribe: (listener: (change: LocalChange) => void) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    readWorkspaceFiles: async () => ({
      files,
      heldPaths: [],
      synced: true,
    }),
    readListedDates: async () => null,
    moveFiles: async (_account: string, _area: string, moves: unknown) => {
      moved.push(moves);
      return moves;
    },
  };
  assert.ok(isStore(fake));
  const store = storage === 'open' ? fake : null;
  const error = storage === 'failed' ? 'The storage did not open.' : null;
  const account = readCachedAccount(
    JSON.stringify({
      accountId: 'me',
      preferences: { appearance: 'system' },
    }),
  );
  assert.ok(account);
  let tree: SidebarTree | null = null;
  let updatedAt: string | undefined;
  let complete = false;
  function Tree(): ReactNode {
    const area = useFiles();
    complete = area.complete;
    updatedAt = area.notes.find((note) => note.path === 'a.md')?.updatedAt;
    tree = useSidebarTree({
      workspaceId: 'area',
      fileId: null,
      openNotePath: null,
      store,
      accountId: 'me',
      files: area,
      folders: useOpenFolders('me', 'area'),
    });
    return null;
  }
  const session = {
    status: 'signed-in',
    account,
    error: null,
    confirmed: true,
    ended: false,
    refresh: () => {},
    recheck: () => {},
    signOut: () => Promise.resolve(),
    adoptPreferences: () => {},
    adoptProfileName: () => {},
  } as const;
  const root = createRoot(document.createElement('div'));
  t.after(() => act(async () => root.unmount()));
  await act(async () => {
    root.render(
      createElement(
        SessionContext.Provider,
        { value: session },
        createElement(
          StoreContext.Provider,
          { value: { origin: page.location.origin, store, error } },
          createElement(FilesProvider, {
            workspaceId: 'area',
            children: createElement(Tree),
          }),
        ),
      ),
    );
  });
  const nodes = () => {
    assert.ok(tree);
    return tree.nodes;
  };
  const drag = () => {
    assert.ok(tree);
    return tree.drag;
  };
  return {
    nodes,
    moved,
    drag,
    complete: () => complete,
    names: () =>
      nodes().map((node) =>
        node.kind === 'folder' ? node.fullPath : node.basename,
      ),
    save: async (path: string, time: string) => {
      files = files.map((one) => (one.path === path ? file(path, time) : one));
      await act(async () => {
        for (const announce of listeners)
          announce({
            accountId: 'me',
            workspaceId: 'area',
            fileId: path,
            kind: 'draft',
          });
      });
      assert.equal(updatedAt, time);
    },
  };
}

await test('a save of a new note keeps the tree, also with an empty folder', async (t) => {
  const tree = await openTree(t, 'name-ascending');
  assert.deepEqual(tree.names(), ['Empty', 'a.md', 'b.md']);
  const before = tree.nodes();
  await tree.save('a.md', '2026-01-03T00:00:00Z');
  assert.equal(tree.nodes(), before);
});

await test('a save moves the note in the order of the last change', async (t) => {
  const tree = await openTree(t, 'updated-descending');
  assert.deepEqual(tree.names(), ['Empty', 'b.md', 'a.md']);
  await tree.save('a.md', '2026-01-03T00:00:00Z');
  assert.deepEqual(tree.names(), ['Empty', 'a.md', 'b.md']);
});

await test('a folder waits for a storage that opens, and not for one that failed', async (t) => {
  const names = ['open', 'opening', 'failed'] as const;
  const complete: boolean[] = [];
  for (const storage of names)
    complete.push((await openTree(t, 'name-ascending', storage)).complete());
  assert.deepEqual(complete, [true, false, true]);
});

await test('a drag moves its row with the rules that the row brought', async (t) => {
  const tree = await openTree(t, 'name-ascending');
  const event: unknown = { dataTransfer: { setData: () => {} } };
  assert.ok(isDrag(event));
  const note = { kind: 'note', fileId: 'a.md', path: 'a.md' } as const;
  assert.equal(tree.drag().accepts('Empty'), false);
  await act(async () => tree.drag().begin(event, [note], treeDragMoves));
  assert.deepEqual(tree.drag().items, [note]);
  assert.equal(tree.drag().accepts('Empty'), true);
  assert.equal(tree.drag().accepts(''), false);
  await act(async () => tree.drag().drop('Empty'));
  assert.equal(tree.moved.length, 1);
  assert.match(JSON.stringify(tree.moved), /Empty\/a\.md/);
  assert.equal(tree.drag().items, null);
  assert.equal(tree.drag().problem, null);
});
