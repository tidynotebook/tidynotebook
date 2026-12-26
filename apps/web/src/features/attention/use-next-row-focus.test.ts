import assert from 'node:assert/strict';
import test from 'node:test';
import { Window } from 'happy-dom';
import { act, createElement } from 'react';
import { useNextRowFocus } from './use-next-row-focus.ts';

const page = new Window({ url: 'https://notes.example' });
for (const [name, value] of Object.entries({
  window: page,
  document: page.document,
  navigator: page.navigator,
  IS_REACT_ACT_ENVIRONMENT: true,
}))
  Object.defineProperty(globalThis, name, { value, configurable: true });
const { createRoot } = await import('react-dom/client');

function Rows({ rows }: { rows: readonly string[] }) {
  const remember = useNextRowFocus();
  return createElement(
    'main',
    null,
    createElement('h1', null, 'Needs attention'),
    rows.map((row) =>
      createElement(
        'li',
        { key: row },
        createElement('button', { id: row, onClick: remember }, 'Apply again'),
        createElement('button', null, 'Discard'),
      ),
    ),
  );
}

await test('the focus goes to the next row when an action removes a row', async (t) => {
  const host = document.createElement('div');
  document.body.append(host);
  const root = createRoot(host);
  t.after(() => act(() => root.unmount()));
  const show = (...rows: string[]) =>
    act(() => root.render(createElement(Rows, { rows })));
  const press = (id: string) =>
    act(() => {
      const button = document.getElementById(id);
      button?.focus();
      button?.click();
    });
  await show('a', 'b', 'c');
  await press('b');
  await show('a', 'b', 'c');
  assert.equal(document.activeElement?.id, 'b', 'a row that stays');
  await show('a', 'c');
  assert.equal(document.activeElement?.id, 'c');
  await press('c');
  await show('a');
  assert.equal(document.activeElement?.id, 'a', 'the last row was removed');
  await press('a');
  await show();
  assert.equal(document.activeElement?.tagName, 'H1');
});
