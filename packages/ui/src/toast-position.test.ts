import assert from 'node:assert/strict';
import test from 'node:test';
import { Window } from 'happy-dom';
import {
  changesSheets,
  followToastPosition,
  toastEdge,
} from './toast-position.ts';

const screen = { top: 0, bottom: 740 };

await test('a notice stands at the foot of the screen with no sheet', () => {
  assert.equal(toastEdge(screen, 94, [], []), 740);
});

await test('a notice stands above a sheet when it fits there', () => {
  assert.equal(toastEdge(screen, 94, [{ top: 118, height: 622 }], []), 118);
  // The sheet still slides in, so its top is lower than its last place.
  assert.equal(toastEdge(screen, 94, [{ top: 700, height: 622 }], []), 118);
  // The highest of two sheets counts.
  const two = [
    { top: 118, height: 622 },
    { top: 440, height: 300 },
  ];
  assert.equal(toastEdge(screen, 94, two, []), 118);
});

await test('a notice stands above the footer of a sheet that leaves no room', () => {
  const sheet = [{ top: 60, height: 680 }];
  const footer = [{ top: 670, height: 70 }];
  assert.equal(toastEdge(screen, 94, sheet, footer), 670);
  assert.equal(toastEdge(screen, 94, sheet, []), 740);
});

await test('a notice reads the area above the keyboard', () => {
  const area = { top: 40, bottom: 420 };
  const sheet = [{ top: 220, height: 200 }];
  assert.equal(toastEdge(area, 94, sheet, []), 220);
  assert.equal(toastEdge(area, 181, sheet, []), 420);
});

await test('a notice covers no action row of a dialog in the middle', () => {
  const row = (top: number) => [{ top, height: 32 }];
  assert.equal(toastEdge(screen, 94, [], [], row(600)), 740);
  assert.equal(toastEdge(screen, 94, [], [], row(640)), 640);
  assert.equal(toastEdge(screen, 94, [], [], [...row(640), ...row(500)]), 640);
});

/** An element that holds its own marks and the ones of its children. */
class FakeElement {
  readonly #own: readonly string[];
  readonly #children: readonly FakeElement[];
  constructor(
    own: readonly string[] = [],
    children: readonly FakeElement[] = [],
  ) {
    this.#own = own;
    this.#children = children;
  }
  matches(selector: string): boolean {
    return selector.split(', ').some((mark) => this.#own.includes(mark));
  }
  querySelector(selector: string): FakeElement | null {
    for (const child of this.#children) {
      if (child.matches(selector)) return child;
      const found = child.querySelector(selector);
      if (found !== null) return found;
    }
    return null;
  }
}

await test('only a change with a sheet or a footer in it moves a notice', (t) => {
  const before = Object.getOwnPropertyDescriptor(globalThis, 'Element');
  Object.defineProperty(globalThis, 'Element', {
    value: FakeElement,
    configurable: true,
  });
  t.after(() => {
    if (before) Object.defineProperty(globalThis, 'Element', before);
    else Reflect.deleteProperty(globalThis, 'Element');
  });
  const change = (addedNodes: object[], removedNodes: object[] = []) => ({
    type: 'childList',
    addedNodes,
    removedNodes,
  });
  const row = new FakeElement([], [new FakeElement()]);
  const text = {};
  assert.equal(changesSheets([]), false);
  assert.equal(changesSheets([change([text, row], [row])]), false);
  for (const mark of [
    '[data-sheet-drag]',
    '[data-phone-sheet-footer]',
    '[data-menu-sheet-actions]',
    '[data-dialog-footer]:not([data-phone-sheet-footer])',
  ]) {
    const marked = new FakeElement([mark]);
    for (const node of [marked, new FakeElement([], [row, marked])]) {
      assert.equal(changesSheets([change([node])]), true, mark);
      assert.equal(changesSheets([change([], [node])]), true, mark);
      assert.equal(changesSheets([change([row]), change([node])]), true, mark);
    }
  }
  const inert = { type: 'attributes', addedNodes: [], removedNodes: [] };
  assert.equal(changesSheets([inert]), true);
});

/** Where a message stands while the header of a phone sheet is in `panel`. */
function edgeWith(panel: string): string {
  const page = new Window({ url: 'https://notes.test/', height: 740 });
  Object.assign(globalThis, {
    window: page,
    document: page.document,
    Element: page.Element,
    HTMLElement: page.HTMLElement,
    MutationObserver: page.MutationObserver,
    requestAnimationFrame: page.requestAnimationFrame.bind(page),
    cancelAnimationFrame: page.cancelAnimationFrame.bind(page),
  });
  page.document.body.innerHTML = `${panel}<div id="layer"></div>`;
  for (const [id, height] of [
    ['panel', 600],
    ['layer', 94],
  ] as const) {
    const box = document.getElementById(id);
    assert.ok(box);
    box.getBoundingClientRect = () => new page.DOMRect(0, 70, 390, height);
    Object.defineProperty(box, 'offsetHeight', { value: height });
  }
  Object.defineProperty(page.document.documentElement, 'clientHeight', {
    value: 740,
  });
  const layer = document.getElementById('layer');
  assert.ok(layer);
  followToastPosition(layer)();
  return layer.style.bottom;
}

await test('only a phone sheet lifts a notice, not a dialog with its header', () => {
  const header = '<div data-sheet-drag=""></div>';
  assert.equal(
    edgeWith(
      `<div id="panel" role="dialog" class="phone-sheet">${header}</div>`,
    ),
    '600px',
  );
  assert.equal(edgeWith(`<div id="panel" role="dialog">${header}</div>`), '');
});
