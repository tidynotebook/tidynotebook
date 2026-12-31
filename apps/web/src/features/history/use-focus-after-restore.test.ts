import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Window } from 'happy-dom';
import { act, createElement, useState, type ReactNode } from 'react';
import { useFocusAfterRestore } from './use-focus-after-restore.ts';

const page = new Window({ url: 'https://notes.example.test/' });
for (const [name, value] of Object.entries({
  window: page,
  document: page.document,
  IS_REACT_ACT_ENVIRONMENT: true,
}))
  Object.defineProperty(globalThis, name, { value, configurable: true });
const { createRoot } = await import('react-dom/client');

const firstPage = ['Newest', 'Middle'];

/** Restore is in a panel on a phone, and in the row on a desktop. */
function Versions({ phone }: { readonly phone: boolean }): ReactNode {
  const [items, setItems] = useState([...firstPage, 'Oldest']);
  const [open, setOpen] = useState('');
  const { openedRow, keepFocus } = useFocusAfterRestore(items);
  const restore = createElement(
    'button',
    {
      onClick: () => {
        keepFocus(phone);
        setOpen('');
        setItems([...firstPage]);
      },
    },
    'Restore',
  );
  return createElement(
    'main',
    null,
    items.map((name) =>
      createElement(
        'li',
        { key: name },
        createElement(
          'button',
          {
            onClick: (event: { currentTarget: HTMLButtonElement }) => {
              openedRow.current = event.currentTarget;
              setOpen(name);
            },
          },
          name,
        ),
        (!phone || open === name) && restore,
      ),
    ),
  );
}

for (const [phone, version, target] of [
  [true, 'Middle', 'Middle'],
  [true, 'Oldest', 'MAIN'],
  [false, 'Middle', 'Restore'],
  [false, 'Oldest', 'MAIN'],
] as const)
  await test(`after Restore of ${version} on a ${phone ? 'phone' : 'desktop'} the focus is on the page`, (t) => {
    const root = createRoot(
      document.body.appendChild(document.createElement('div')),
    );
    t.after(() => act(() => root.unmount()));
    act(() => root.render(createElement(Versions, { phone })));
    const row = Array.from(document.querySelectorAll('li')).find((item) =>
      item.textContent.startsWith(version),
    );
    const press = (at: number) => {
      const button = row?.querySelectorAll('button')[at];
      assert.ok(button);
      button.focus();
      act(() => button.click());
    };
    press(0);
    press(1);
    const { activeElement } = document;
    assert.ok(activeElement?.isConnected);
    assert.equal(
      activeElement.tagName === 'MAIN' ? 'MAIN' : activeElement.textContent,
      target,
    );
  });
