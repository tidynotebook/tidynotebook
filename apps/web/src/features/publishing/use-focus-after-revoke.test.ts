import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Window } from 'happy-dom';
import { act, createElement, type ReactNode } from 'react';
import { useFocusAfterRevoke } from './use-focus-after-revoke.ts';

const page = new Window({ url: 'https://notes.example.test/' });
for (const [name, value] of Object.entries({
  window: page,
  document: page.document,
  HTMLElement: page.HTMLElement,
  IS_REACT_ACT_ENVIRONMENT: true,
}))
  Object.defineProperty(globalThis, name, { value, configurable: true });
const { createRoot } = await import('react-dom/client');

function Links({ links }: { readonly links: readonly string[] }): ReactNode {
  const { content, revokedAt } = useFocusAfterRevoke(links, null);
  return createElement(
    'main',
    null,
    createElement(
      'div',
      { ref: content, hidden: links.length === 0 },
      links.map((name, at) =>
        createElement(
          'li',
          { key: name },
          createElement(
            'button',
            {
              onClick: () => {
                revokedAt.current = at;
              },
            },
            name,
          ),
        ),
      ),
    ),
  );
}

await test('after each revoked link, also the last one, a visible place has the focus', (t) => {
  const root = createRoot(
    document.body.appendChild(document.createElement('div')),
  );
  t.after(() => act(() => root.unmount()));
  const show = (...links: string[]) =>
    act(() => root.render(createElement(Links, { links })));
  const revoke = (at: number, ...left: string[]) => {
    const button = document.querySelectorAll<HTMLElement>('li button')[at];
    assert.ok(button);
    button.focus();
    button.click();
    show(...left);
    const { activeElement } = document;
    assert.ok(activeElement);
    assert.notEqual(activeElement, document.body);
    assert.equal(activeElement.closest('[hidden]'), null);
    return activeElement;
  };
  show('Plan', 'Garden', 'Notes');
  assert.equal(revoke(0, 'Garden', 'Notes').textContent, 'Garden');
  assert.equal(revoke(1, 'Garden').textContent, 'Garden');
  assert.equal(revoke(0).tagName, 'MAIN');
});
