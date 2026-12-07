/** Escape closes a dialog, except while an input method composes text. */
import assert from 'node:assert/strict';
import test from 'node:test';
import { Window } from 'happy-dom';
import { act, createElement } from 'react';

await test('Escape during composition keeps the dialog open, and a plain Escape closes it', async () => {
  const browser = new Window({ url: 'http://localhost/' });
  const names = [
    'window',
    'document',
    'navigator',
    'HTMLElement',
    'Element',
    'Node',
    'getComputedStyle',
    'requestAnimationFrame',
    'cancelAnimationFrame',
  ] as const;
  const originals = new Map<string, PropertyDescriptor | undefined>();
  for (const name of names) {
    originals.set(name, Object.getOwnPropertyDescriptor(globalThis, name));
    const value: unknown = browser[name];
    Object.defineProperty(globalThis, name, {
      configurable: true,
      value:
        typeof value === 'function' && /^[a-z]/.test(name)
          ? value.bind(browser)
          : value,
    });
  }
  const originalAct = Object.getOwnPropertyDescriptor(
    globalThis,
    'IS_REACT_ACT_ENVIRONMENT',
  );
  Object.defineProperty(globalThis, 'IS_REACT_ACT_ENVIRONMENT', {
    configurable: true,
    value: true,
  });
  const { createRoot } = await import('react-dom/client');
  const { Dialog, DialogBody, TextField } =
    await import('../../packages/ui/dist/index.js');
  const host = document.createElement('div');
  document.body.append(host);
  const root = createRoot(host);
  let closes = 0;
  try {
    await act(async () =>
      root.render(
        createElement(Dialog, {
          open: true,
          onClose: () => {
            closes += 1;
          },
          title: 'Search',
          titleId: 'search-title',
          children: createElement(DialogBody, {
            children: createElement(TextField, {
              id: 'query',
              label: 'Query',
              value: '',
              onChange: () => {},
              autoFocus: true,
            }),
          }),
        }),
      ),
    );
    const field = document.querySelector<HTMLInputElement>('#query');
    assert.ok(field);
    const press = (isComposing: boolean) =>
      act(async () => {
        field.dispatchEvent(
          new window.KeyboardEvent('keydown', {
            key: 'Escape',
            bubbles: true,
            isComposing,
          }),
        );
      });
    await press(true);
    assert.equal(closes, 0);
    await press(false);
    assert.equal(closes, 1);
  } finally {
    await act(async () => root.unmount());
    host.remove();
    for (const [name, descriptor] of originals) {
      if (descriptor === undefined) Reflect.deleteProperty(globalThis, name);
      else Object.defineProperty(globalThis, name, descriptor);
    }
    if (originalAct === undefined)
      Reflect.deleteProperty(globalThis, 'IS_REACT_ACT_ENVIRONMENT');
    else
      Object.defineProperty(
        globalThis,
        'IS_REACT_ACT_ENVIRONMENT',
        originalAct,
      );
    await browser.happyDOM.close();
  }
});
