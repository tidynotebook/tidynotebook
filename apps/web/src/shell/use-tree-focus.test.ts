import assert from 'node:assert/strict';
import test from 'node:test';
import { Window } from 'happy-dom';
import {
  act,
  createElement,
  useRef,
  useState,
  type FocusEvent,
  type ReactNode,
} from 'react';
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
async function openTree(order: readonly string[]) {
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
      focusKey: null,
      openKey: null,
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

/** A tree with one row for each note, whose open note the test changes. */
async function openNotes(openKey: string | null) {
  let order = ['a', 'b', 'c'];
  const container = document.body.appendChild(document.createElement('div'));
  function Tree({ open }: { readonly open: string | null }): ReactNode {
    const elements = useRef(new Map<string, HTMLElement>());
    const [focusKey, place] = useState<string | null>(null);
    const tree = useTreeFocus({
      order,
      indexByKey: new Map(order.map((key, index) => [key, index])),
      elements,
      reveal: () => {},
      focusKey,
      openKey: open,
      place,
    });
    return order.map((key) =>
      createElement('button', {
        key,
        id: key,
        ref: (element: HTMLButtonElement) => {
          elements.current.set(key, element);
          return () => elements.current.delete(key);
        },
        onFocus: (event: FocusEvent<HTMLElement>) => {
          tree.entered(event.currentTarget);
          place(key);
        },
        onBlur: (event: FocusEvent<HTMLElement>) =>
          tree.left(event.currentTarget),
      }),
    );
  }
  const root = createRoot(container);
  const open = (key: string | null) =>
    act(async () => root.render(createElement(Tree, { open: key })));
  await open(openKey);
  return {
    open,
    remove: (key: string) => {
      order = order.filter((row) => row !== key);
      return open(null);
    },
    focus: (key: string) =>
      act(async () => document.getElementById(key)?.focus()),
    focused: () => document.activeElement?.id ?? '',
    close: () => act(async () => root.unmount()),
  };
}

await test('the focus goes to the row of a note that the search or Back opens', async () => {
  const tree = await openNotes('a');
  await tree.focus('a');
  await tree.open('b');
  assert.equal(tree.focused(), 'b');
  await tree.focus('c');
  await tree.open('a');
  assert.equal(tree.focused(), 'c');
  await tree.close();
});

await test('the focus ring stays when a row leaves the tree', async () => {
  const { dataset } = document.documentElement;
  const tree = await openNotes(null);
  document.addEventListener('focusin', () => (dataset['focusRing'] = 'hidden'));
  await tree.focus('a');
  dataset['focusRing'] = 'visible';
  await tree.remove('a');
  assert.equal(tree.focused(), 'b');
  assert.equal(dataset['focusRing'], 'visible');
  dataset['focusRing'] = 'hidden';
  await tree.remove('b');
  assert.equal(tree.focused(), 'c');
  assert.equal(dataset['focusRing'], 'hidden');
  await tree.close();
});
