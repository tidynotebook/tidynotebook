import assert from 'node:assert/strict';
import test from 'node:test';
import { Window } from 'happy-dom';
import { act, createElement } from 'react';

const page = new Window({ url: 'https://notes.example.test/login' });
for (const [name, value] of Object.entries({
  window: page,
  document: page.document,
  navigator: page.navigator,
  HTMLElement: page.HTMLElement,
  IS_REACT_ACT_ENVIRONMENT: true,
}))
  Object.defineProperty(globalThis, name, { value, configurable: true });
const { createRoot } = await import('react-dom/client');
const { NoAnswer } = await import('./no-answer.tsx');

await test('a new try keeps the focus and asks one time, and its failure is a new message', async () => {
  const host = document.createElement('div');
  document.body.replaceChildren(host);
  const root = createRoot(host);
  let asked = 0;
  const show = (reading: boolean) =>
    act(async () =>
      root.render(
        createElement(NoAnswer, {
          failure: { message: 'The server could not be reached.', reading },
          onTryAgain: () => (asked += 1),
        }),
      ),
    );
  await show(false);
  const button = host.querySelector('button');
  const alert = host.querySelector('[role=alert]');
  assert.ok(button && alert);
  button.focus();
  await act(async () => button.click());
  await show(true);
  await act(async () => button.click());
  assert.equal(asked, 1);
  assert.equal(document.activeElement, button);
  assert.equal(host.querySelector('[role=alert]'), alert);
  await show(false);
  assert.equal(document.activeElement, button);
  assert.notEqual(host.querySelector('[role=alert]'), alert);
  await act(async () => root.unmount());
});
