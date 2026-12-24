import assert from 'node:assert/strict';
import test from 'node:test';
import { Window } from 'happy-dom';
import { act, createElement, useState } from 'react';
import { WeekPages } from './week-pages.tsx';

const page = new Window({ url: 'https://notes.example' });
for (const [name, value] of Object.entries({
  window: page,
  document: page.document,
  navigator: page.navigator,
  IS_REACT_ACT_ENVIRONMENT: true,
}))
  Object.defineProperty(globalThis, name, { value, configurable: true });
const { createRoot } = await import('react-dom/client');

await test('the way back to the first week keeps the focus', async (t) => {
  let shown = 0;
  function Weeks() {
    const [week, show] = useState(1);
    shown = week;
    return createElement(WeekPages, { week, show });
  }
  const box = document.createElement('div');
  document.body.append(box);
  const root = createRoot(box);
  t.after(() => act(async () => root.unmount()));
  await act(async () => root.render(createElement(Weeks)));
  const previous = box.querySelector<HTMLButtonElement>(
    'button[aria-label="Previous week"]',
  );
  assert.ok(previous);
  previous.focus();
  await act(async () => previous.click());
  assert.equal(shown, 0);
  assert.ok(document.activeElement === previous, 'the button has the focus');
  assert.equal(previous.disabled, false);
  assert.equal(previous.getAttribute('aria-disabled'), 'true');
  await act(async () => previous.click());
  assert.equal(shown, 0);
});
