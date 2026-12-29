/** The focus stays in the list of devices when a device goes away. */
import assert from 'node:assert/strict';
import test from 'node:test';
import { Window } from 'happy-dom';
import { act, createElement } from 'react';
import { useDeviceFocus } from './use-device-focus.ts';

const page = new Window({ url: 'https://notes.example.test/' });
for (const [name, value] of Object.entries({
  window: page,
  document: page.document,
  IS_REACT_ACT_ENVIRONMENT: true,
}))
  Object.defineProperty(globalThis, name, { value, configurable: true });
const { createRoot } = await import('react-dom/client');

for (const [press, focused] of [
  ['A', 'B'],
  ['B', 'C'],
  ['C', 'B'],
] as const)
  await test(`the focus goes from ${press} to ${focused}, then to the page`, async (t) => {
    let leave = (_at: number): void => {};
    function List({ names }: { readonly names: readonly string[] }) {
      const { list, leaveRow } = useDeviceFocus(names.length);
      leave = leaveRow;
      return createElement(
        'main',
        null,
        createElement(
          'ul',
          { ref: list },
          names.map((name) =>
            createElement(
              'li',
              { key: name },
              createElement('button', null, name),
            ),
          ),
        ),
      );
    }
    const holder = page.document.createElement('div');
    page.document.body.append(holder);
    // @ts-expect-error The document of the test is no document of the browser.
    const root = createRoot(holder);
    t.after(() => act(async () => root.unmount()));
    const show = (names: readonly string[]) =>
      act(async () => root.render(createElement(List, { names })));
    const all = ['A', 'B', 'C'];
    await show(all);
    page.document.querySelectorAll('button')[all.indexOf(press)]?.focus();
    leave(all.indexOf(press));
    await show(all.filter((name) => name !== press));
    assert.equal(page.document.activeElement?.textContent, focused);
    leave(0);
    await show([]);
    assert.equal(page.document.activeElement?.tagName, 'MAIN');
  });
