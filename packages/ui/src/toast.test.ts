/** Messages of different parts of the page share one layer. */
import assert from 'node:assert/strict';
import test from 'node:test';
import { Window } from 'happy-dom';
import { act, createElement } from 'react';
import { createRoot } from 'react-dom/client';
import { Toast, ToastStack } from './toast.tsx';

const page = new Window({ url: 'https://notes.test/' });
Object.assign(globalThis, {
  IS_REACT_ACT_ENVIRONMENT: true,
  window: page,
  document: page.document,
  Element: page.Element,
  HTMLElement: page.HTMLElement,
  MutationObserver: page.MutationObserver,
  requestAnimationFrame: page.requestAnimationFrame.bind(page),
  cancelAnimationFrame: page.cancelAnimationFrame.bind(page),
});

const mount = () => {
  const place = document.createElement('div');
  document.body.append(place);
  return createRoot(place);
};
const layers = () => document.querySelectorAll('[data-toast-layer]');
const messages = () =>
  [...document.querySelectorAll('[data-toast-message]')].map(
    (text) => text.textContent,
  );

await test('messages of different parts of the page share one layer', async () => {
  const shell = mount();
  const list = mount();
  await act(async () =>
    shell.render(
      createElement(
        ToastStack,
        null,
        createElement(Toast, { message: 'Not saved' }),
      ),
    ),
  );
  await act(async () =>
    list.render(createElement(Toast, { message: 'The list did not load.' })),
  );
  assert.equal(layers().length, 1);
  assert.deepEqual(messages(), ['Not saved', 'The list did not load.']);
  // The first message is the lowest one, so a later message moves no other.
  assert.match(layers()[0]?.className ?? '', /flex-col-reverse/);

  await act(async () => shell.unmount());
  assert.deepEqual(messages(), ['The list did not load.']);
  await act(async () => list.unmount());
  assert.equal(layers().length, 0);

  const again = mount();
  await act(async () =>
    again.render(createElement(Toast, { message: 'Moved' })),
  );
  assert.equal(layers().length, 1);
  await act(async () => again.unmount());
});
