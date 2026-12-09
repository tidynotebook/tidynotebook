import assert from 'node:assert/strict';
import test from 'node:test';
import { Window } from 'happy-dom';
import { act, createElement, useState } from 'react';

await test('the source link form returns focus to its edit or add button', async () => {
  const browser = new Window({ url: 'http://localhost/' });
  const values = {
    window: browser,
    document: browser.document,
    navigator: browser.navigator,
    HTMLElement: browser.HTMLElement,
    Element: browser.Element,
    Node: browser.Node,
    IS_REACT_ACT_ENVIRONMENT: true,
  };
  const originals = new Map(
    Object.keys(values).map((key) => [
      key,
      Object.getOwnPropertyDescriptor(globalThis, key),
    ]),
  );
  for (const [key, value] of Object.entries(values))
    Object.defineProperty(globalThis, key, { value, configurable: true });
  const { createRoot } = await import('react-dom/client');
  const { TaskSource } =
    await import('../../apps/web/dist/features/tasks/source.js');
  const container = document.createElement('div');
  document.body.append(container);
  const root = createRoot(container);
  let delayRefresh = false;
  let refresh: (() => void) | null = null;
  function Details({
    initial,
    request,
  }: {
    readonly initial: string | null;
    readonly request: number;
  }) {
    const [url, setUrl] = useState(initial);
    return createElement(
      'div',
      null,
      createElement('button', { type: 'button', id: 'actions' }, 'Actions'),
      createElement(TaskSource, {
        url,
        readOnly: false,
        editRequest: request,
        save: (next: string | null) => {
          if (delayRefresh) refresh = () => setUrl(next);
          else setUrl(next);
          return Promise.resolve(true);
        },
        fallbackFocus: () => document.getElementById('actions')?.focus(),
      }),
    );
  }
  async function render(initial: string | null, request: number) {
    await act(async () => {
      root.render(createElement(Details, { initial, request }));
    });
  }
  function button(name: string) {
    const found = [...container.querySelectorAll('button')].find(
      (item) =>
        item.textContent === name || item.getAttribute('aria-label') === name,
    );
    assert.ok(found, name);
    return found;
  }
  let escapesOutside = 0;
  const countEscape = (event: KeyboardEvent) => {
    if (event.key === 'Escape') escapesOutside += 1;
  };
  function escape(target: Element, isComposing = false) {
    return act(async () => {
      target.dispatchEvent(
        new window.KeyboardEvent('keydown', {
          key: 'Escape',
          bubbles: true,
          isComposing,
        }),
      );
    });
  }
  document.addEventListener('keydown', countEscape);
  try {
    await render(null, 0);
    await render(null, 1);
    assert.equal(document.activeElement, container.querySelector('input'));
    await act(async () => button('Cancel').click());
    assert.equal(container.querySelector('input'), null);
    assert.equal(document.activeElement, button('Add source link'));

    await render(null, 2);
    const input = container.querySelector('input');
    assert.ok(input);
    await escape(input, true);
    assert.equal(container.querySelector('input'), input);
    assert.ok(input.closest('[data-dialog-escape="local"]'));
    await escape(input);
    assert.equal(container.querySelector('input'), null);
    assert.equal(document.activeElement, button('Add source link'));

    await render(null, 3);
    await escape(button('Save'));
    assert.equal(container.querySelector('input'), null);
    assert.equal(document.activeElement, button('Add source link'));
    assert.equal(escapesOutside, 0);

    await act(async () => root.unmount());
    const second = createRoot(container);
    await act(async () => {
      second.render(
        createElement(Details, {
          initial: 'https://example.com/issue',
          request: 0,
        }),
      );
    });
    await act(async () => button('Edit source link').click());
    await act(async () => button('Cancel').click());
    assert.equal(document.activeElement, button('Edit source link'));
    delayRefresh = true;
    await act(async () => button('Edit source link').click());
    await act(async () => button('Remove').click());
    assert.equal(container.querySelector('a'), null);
    assert.equal(document.activeElement, button('Add source link'));
    await act(async () => refresh?.());
    assert.equal(document.activeElement, button('Add source link'));
    await act(async () => second.unmount());

    const third = createRoot(container);
    await act(async () => {
      third.render(
        createElement(Details, {
          initial: 'https://example.com/issue',
          request: 0,
        }),
      );
    });
    await act(async () => button('Edit source link').click());
    const field = container.querySelector('input');
    assert.ok(field);
    await act(async () => {
      Object.getOwnPropertyDescriptor(
        window.HTMLInputElement.prototype,
        'value',
      )?.set?.call(field, '');
      field.dispatchEvent(new window.Event('input', { bubbles: true }));
    });
    await act(async () => button('Save').click());
    assert.equal(container.querySelector('a'), null);
    assert.equal(document.activeElement, button('Add source link'));
    await act(async () => refresh?.());
    assert.equal(container.querySelector('a'), null);
    assert.equal(document.activeElement, button('Add source link'));
    await act(async () => third.unmount());
  } finally {
    document.removeEventListener('keydown', countEscape);
    for (const [key, value] of originals) {
      if (value) Object.defineProperty(globalThis, key, value);
      else Reflect.deleteProperty(globalThis, key);
    }
    await browser.happyDOM.close();
  }
});
