import assert from 'node:assert/strict';
import test from 'node:test';
import { Window } from 'happy-dom';
import { act, createElement, useRef, type ReactNode } from 'react';
import { useTreeFocus } from './use-tree-focus.ts';

const page = new Window();
for (const [name, value] of Object.entries({
  window: page,
  document: page.document,
  navigator: page.navigator,
  IS_REACT_ACT_ENVIRONMENT: true,
}))
  Object.defineProperty(globalThis, name, { value, configurable: true });
const { createRoot } = await import('react-dom/client');

/** A tree that has only some of its rows in the document. */
async function openTree(
  order: readonly string[],
  renamed: { readonly from: string; readonly to: string } | null = null,
) {
  const focused: [string, boolean][] = [];
  const revealed: number[] = [];
  let tree: ReturnType<typeof useTreeFocus> | null = null;
  function Tree({
    order: rows,
    shown,
  }: {
    readonly order: readonly string[];
    readonly shown: readonly string[];
  }): ReactNode {
    const elements = useRef(new Map<string, HTMLElement>());
    tree = useTreeFocus({
      order: rows,
      indexByKey: new Map(rows.map((key, index) => [key, index])),
      elements,
      reveal: (index) => revealed.push(index),
      focusKey: renamed?.from ?? null,
      keyAfter: (key) => (key === renamed?.from ? renamed.to : undefined),
      place: () => {},
    });
    return shown.map((key) =>
      createElement('button', {
        key,
        ref: (element: HTMLButtonElement) => {
          element.focus = (options) =>
            focused.push([key, options?.preventScroll === true]);
          elements.current.set(key, element);
          return () => elements.current.delete(key);
        },
      }),
    );
  }
  const root = createRoot(document.createElement('div'));
  const show = (rows: readonly string[], shown: readonly string[]) =>
    act(async () => root.render(createElement(Tree, { order: rows, shown })));
  await show(order, order.slice(0, 2));
  assert.ok(tree !== null);
  return { focused, revealed, show, tree: () => tree };
}

await test('a row outside the window takes the focus and does not scroll back', async () => {
  const order = ['a', 'b', 'c', 'd'];
  const { focused, revealed, show, tree } = await openTree(order);
  tree()?.focusRow('d');
  assert.deepEqual(revealed, [3]);
  assert.deepEqual(focused, []);
  await show(order, ['a', 'b', 'd']);
  assert.deepEqual(focused, [['d', true]]);
  tree()?.focusRow('b');
  assert.deepEqual(focused.at(-1), ['b', false]);
});

await test('a new row that the tree did not know yet scrolls into view', async () => {
  const { focused, revealed, show, tree } = await openTree(['a', 'b']);
  tree()?.focusWhenShown('new');
  await show(['a', 'b', 'new'], ['a', 'b', 'new']);
  assert.deepEqual(revealed, []);
  assert.deepEqual(focused, [['new', false]]);
});

await test('the focus follows a folder that a rename gives a new row', async () => {
  const { focused, show, tree } = await openTree(['large', 'inner'], {
    from: 'large',
    to: 'huge',
  });
  const row = document.createElement('div');
  tree()?.entered(row);
  await show(['huge', 'inner'], ['huge', 'inner']);
  assert.deepEqual(focused.at(-1), ['huge', false]);
});
