/** The picker opens on the colour of the mark, with no other colour before it. */
import assert from 'node:assert/strict';
import test from 'node:test';
import { Window } from 'happy-dom';
import { createElement, useLayoutEffect, useRef } from 'react';
import { useMarkColour } from './use-mark-colour.ts';

const window = new Window();
Object.assign(globalThis, {
  window,
  document: window.document,
  getComputedStyle: window.getComputedStyle.bind(window),
  HTMLElement: window.HTMLElement,
  MutationObserver: window.MutationObserver,
});
const { createRoot } = await import('react-dom/client');

await test('a tone has its colour before the first paint', async (t) => {
  const place = document.createElement('div');
  document.body.append(place);
  const root = createRoot(place);
  t.after(() => root.unmount());
  const { promise, resolve } = Promise.withResolvers<string | null>();
  function Mark() {
    const mark = useRef<HTMLSpanElement>(null);
    const colour = useMarkColour('violet', mark);
    // The browser cannot paint before a microtask of the first commit.
    useLayoutEffect(() => queueMicrotask(() => resolve(place.textContent)), []);
    return createElement(
      'span',
      {
        ref: (element: HTMLSpanElement | null) => {
          element?.style.setProperty('--color-live-0', '#7446a8');
          mark.current = element;
        },
      },
      colour,
    );
  }
  root.render(createElement(Mark));
  assert.equal(await promise, '#7446a8');
});
