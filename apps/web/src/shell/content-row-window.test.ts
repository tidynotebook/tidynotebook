import assert from 'node:assert/strict';
import test from 'node:test';
import { Window } from 'happy-dom';
import { act, createElement, type ReactNode } from 'react';
import { useContentRowWindow } from './content-row-window.ts';

const page = new Window();
const frames: (() => void)[] = [];
const observers = new Set<() => void>();
for (const [name, value] of Object.entries({
  window: page,
  document: page.document,
  navigator: page.navigator,
  Node: page.Node,
  HTMLElement: page.HTMLElement,
  DOMRect: page.DOMRect,
  getComputedStyle: page.getComputedStyle.bind(page),
  requestAnimationFrame: (run: () => void) => frames.push(run),
  ResizeObserver: class {
    readonly run: () => void;
    constructor(run: () => void) {
      this.run = run;
    }
    observe(): void {
      observers.add(this.run);
    }
    disconnect(): void {
      observers.delete(this.run);
    }
  },
  IS_REACT_ACT_ENVIRONMENT: true,
}))
  Object.defineProperty(globalThis, name, { value, configurable: true });
const { createRoot } = await import('react-dom/client');

const gap = 4;
const viewHeight = 400;

function List({
  name,
  count,
  pinned,
}: {
  readonly name: string;
  readonly count: number;
  readonly pinned: number | null;
}): ReactNode {
  const keys = Array.from({ length: count }, (_, row) => `${name}${row}`);
  const { indexes, listRef } = useContentRowWindow(keys, pinned);
  return createElement(
    'ul',
    { ref: listRef, style: { rowGap: `${gap}px` } },
    indexes.map((row) =>
      createElement('li', { key: row, id: `${name}${row}` }, row),
    ),
  );
}

/** The part of a layout engine that the hook reads: one column of rows. */
async function openLists(
  groups: readonly {
    readonly name: string;
    readonly count: number;
    readonly pinned?: number;
  }[],
  rowHeight: number,
) {
  let height = rowHeight;
  let top = 0;
  const scroller = document.createElement('div');
  scroller.style.overflowY = 'auto';
  document.body.append(scroller);
  const lists = () => [...scroller.querySelectorAll('ul')];
  const listHeight = (list: Element) => {
    const { paddingTop, paddingBottom } = getComputedStyle(list);
    const rows = list.children.length;
    return (
      (parseFloat(paddingTop) || 0) +
      (parseFloat(paddingBottom) || 0) +
      rows * height +
      Math.max(0, rows - 1) * gap
    );
  };
  const total = () => lists().reduce((sum, list) => sum + listHeight(list), 0);
  Object.defineProperty(scroller, 'clientHeight', { value: viewHeight });
  Object.defineProperty(scroller, 'scrollHeight', { get: total });
  Object.defineProperty(scroller, 'scrollTop', {
    get: () => top,
    set(next: number) {
      top = Math.min(Math.max(0, next), Math.max(0, total() - viewHeight));
    },
  });
  const topOf = (element: unknown): number => {
    let place = -top;
    for (const list of lists()) {
      if (list === element) return place;
      const row = [...list.children].findIndex((child) => child === element);
      if (row >= 0) {
        const before = parseFloat(getComputedStyle(list).paddingTop) || 0;
        return place + before + row * (height + gap);
      }
      place += listHeight(list);
    }
    return 0;
  };
  HTMLElement.prototype.getBoundingClientRect = function () {
    const box = this.tagName === 'LI' ? height : viewHeight;
    return new DOMRect(0, topOf(this), 300, box);
  };
  const settle = async () => {
    for (let turn = 0; turn < 6; turn += 1)
      await act(async () => {
        for (const run of observers) run();
        for (const run of frames.splice(0)) run();
      });
  };
  const root = createRoot(scroller);
  await act(async () =>
    root.render(
      groups.map(({ name, count, pinned = null }) =>
        createElement(List, { key: name, name, count, pinned }),
      ),
    ),
  );
  await settle();
  return {
    scroller,
    total,
    async scrollTo(place: number) {
      scroller.scrollTop = place;
      await settle();
    },
    async changeRows(next: number) {
      height = next;
      document.documentElement.style.setProperty(
        '--spacing-tree-row',
        `${next}px`,
      );
      await settle();
    },
    rowTop(id: string) {
      const row = document.getElementById(id);
      return row === null ? null : topOf(row);
    },
    async close() {
      await act(async () => root.unmount());
      assert.equal(scroller.style.overflowAnchor, '');
      document.documentElement.style.removeProperty('--spacing-tree-row');
      scroller.remove();
    },
  };
}

for (const [from, to] of [
  [36, 28],
  [36, 44],
  [44, 28],
] as const)
  await test(`row 200 keeps its place when rows go from ${from} to ${to} px`, async () => {
    const view = await openLists([{ name: 'row', count: 300 }], from);
    await view.scrollTo(200 * (from + gap));
    assert.equal(view.rowTop('row200'), 0);
    await view.changeRows(to);
    assert.equal(view.rowTop('row200'), 0);
    assert.equal(view.total(), 300 * (to + gap) - gap);
    assert.equal(view.scroller.style.overflowAnchor, 'none');
    await view.close();
  });

await test('a list keeps its place below another list and with a kept row', async () => {
  for (const to of [28, 44]) {
    const view = await openLists(
      [
        { name: 'first', count: 150, pinned: 2 },
        { name: 'second', count: 150, pinned: 3 },
      ],
      36,
    );
    await view.scrollTo(150 * 40 - gap + 100 * 40);
    const before = view.rowTop('second100');
    assert.notEqual(before, null);
    await view.changeRows(to);
    assert.equal(view.rowTop('second100'), before);
    assert.equal(view.total(), 2 * (150 * (to + gap) - gap));
    await view.close();
  }
});
