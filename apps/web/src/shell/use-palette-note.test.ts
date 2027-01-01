import assert from 'node:assert/strict';
import test, { type TestContext } from 'node:test';
import { Window } from 'happy-dom';
import { act, createElement, type ReactNode } from 'react';
import { MemoryRouter } from 'react-router';
import type { LocalStore } from '@tidynotebook/sync';
import { FilesContext, useFiles } from './files-context.ts';
import type { PaletteFrame } from './palette-actions.ts';
import { usePaletteNote } from './use-palette-note.ts';

const page = new Window({ url: 'https://notes.example.test/' });
for (const [name, value] of Object.entries({
  window: page,
  document: page.document,
  IS_REACT_ACT_ENVIRONMENT: true,
}))
  Object.defineProperty(globalThis, name, { value, configurable: true });
const { createRoot } = await import('react-dom/client');

const isStore = (store: unknown): store is LocalStore =>
  typeof store === 'object' && store !== null && 'moveFiles' in store;
const isFrame = (frame: unknown): frame is PaletteFrame =>
  typeof frame === 'object' && frame !== null && 'workspaceId' in frame;

/** The steps of the palette for the note `Plan.md`, as the list shows it. */
async function openActions(t: TestContext) {
  let path = 'Plan.md';
  let query = '';
  let closed = false;
  const fakeStore: unknown = {
    readWorkspaceFiles: async () => ({
      files: [{ fileId: 'plan', path, kind: 'note', deleted: false }],
      heldPaths: [],
    }),
    moveFiles: async (
      _account: string,
      _area: string,
      moves: readonly { readonly toPath: string }[],
    ) => {
      path = moves[0]?.toPath ?? path;
      return moves;
    },
  };
  const fakeFrame: unknown = { workspaceId: 'area', readOnly: false };
  assert.ok(isStore(fakeStore) && isFrame(fakeFrame));
  const [store, frame] = [fakeStore, fakeFrame];
  let steps: ReturnType<typeof usePaletteNote> | null = null;
  function Steps(): ReactNode {
    steps = usePaletteNote({
      store,
      accountId: 'me',
      frame,
      closeThen: () => {},
      onClose: () => {
        closed = true;
      },
      setQuery: (next) => {
        query = next;
      },
    });
    return null;
  }
  function Files({ children }: { readonly children: ReactNode }): ReactNode {
    const note = {
      fileId: 'plan',
      path,
      createdAt: '',
      updatedAt: '',
      localOnly: false,
      unsent: false,
    };
    const value = { ...useFiles(), notes: [note], namesInUse: [note] };
    return createElement(FilesContext.Provider, { value }, children);
  }
  const root = createRoot(document.createElement('div'));
  t.after(() => act(async () => root.unmount()));
  const render = () =>
    act(async () =>
      root.render(
        createElement(MemoryRouter, {
          children: createElement(Files, { children: createElement(Steps) }),
        }),
      ),
    );
  await render();
  const current = () => {
    assert.ok(steps);
    return steps;
  };
  await act(async () => current().list({ fileId: 'plan', path: 'Plan.md' }));
  return {
    message: () => current().message,
    query: () => query,
    path: () => path,
    closed: () => closed,
    renamedElsewhere: async (next: string) => {
      path = next;
      await render();
    },
    run: (id: string, typed = '') =>
      act(async () => {
        const action = current()
          .step?.actions(typed)
          .find((one) => one.id === id);
        assert.ok(action?.run);
        action.run();
      }),
  };
}

await test('a rename starts from the name that the field shows, also when another device changed it before', async (t) => {
  const palette = await openActions(t);
  await palette.renamedElsewhere('Yearly plan.md');
  await palette.run('rename');
  assert.equal(palette.query(), 'Yearly plan');
  await palette.run('rename-to', 'My plan');
  assert.equal(palette.message(), '');
  assert.equal(palette.path(), 'My plan.md');
  assert.ok(palette.closed());
});

await test('a name that another device gave while the field is open stays until the second try', async (t) => {
  const palette = await openActions(t);
  await palette.run('rename');
  await palette.renamedElsewhere('Yearly plan.md');
  await palette.run('rename-to', 'My plan');
  assert.equal(
    palette.message(),
    'Plan is now at Yearly plan, so nothing changed.',
  );
  assert.equal(palette.path(), 'Yearly plan.md');
  assert.ok(!palette.closed());
  await palette.run('rename-to', 'My plan');
  assert.equal(palette.path(), 'My plan.md');
});
