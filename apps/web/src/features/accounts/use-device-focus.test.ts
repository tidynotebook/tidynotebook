/** The focus stays in the list of devices when a device goes away. */
import assert from 'node:assert/strict';
import test, { type TestContext } from 'node:test';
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

async function openList(t: TestContext, names: readonly string[]) {
  let leave = (_id: string): void => {};
  function List({ ids }: { readonly ids: readonly string[] }) {
    const { list, leaveRow } = useDeviceFocus(ids);
    leave = leaveRow;
    const rows = ids.map((id) =>
      createElement('li', { key: id }, createElement('button', null, id)),
    );
    return createElement(
      'main',
      null,
      createElement('ul', { ref: list }, rows),
    );
  }
  const holder = page.document.createElement('div');
  page.document.body.append(holder);
  // @ts-expect-error The document of the test is no document of the browser.
  const root = createRoot(holder);
  t.after(() => act(async () => root.unmount()));
  const show = (...ids: readonly string[]) =>
    act(async () => root.render(createElement(List, { ids })));
  await show(...names);
  return {
    show,
    press: (id: string) => {
      [...page.document.querySelectorAll('button')]
        .find((button) => button.textContent === id)
        ?.focus();
      leave(id);
    },
    focused: () => page.document.activeElement,
  };
}

for (const [press, next] of [
  ['A', 'B'],
  ['B', 'C'],
  ['C', 'B'],
] as const)
  await test(`the focus goes from ${press} to ${next}, then to the page`, async (t) => {
    const { show, press: leave, focused } = await openList(t, ['A', 'B', 'C']);
    leave(press);
    await show(...['A', 'B', 'C'].filter((id) => id !== press));
    assert.equal(focused()?.textContent, next);
    leave(next);
    await show();
    assert.equal(focused()?.tagName, 'MAIN');
  });

await test('a second device that goes away after the first one gives the focus on', async (t) => {
  const { show, press, focused } = await openList(t, ['A', 'B', 'C']);
  press('A');
  press('B');
  await show('B', 'C');
  assert.equal(focused()?.textContent, 'B');
  await show('C');
  assert.equal(focused()?.textContent, 'C');
});

await test('a new device at the same time does not take the focus from the list', async (t) => {
  const { show, press, focused } = await openList(t, ['A', 'B']);
  press('A');
  await show('B', 'C');
  assert.equal(focused()?.textContent, 'B');
});
