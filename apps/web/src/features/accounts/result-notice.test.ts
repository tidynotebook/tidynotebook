import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Window } from 'happy-dom';
import { act, createElement, type ComponentProps } from 'react';

const page = new Window({ url: 'https://notes.example.test/' });
for (const [name, value] of Object.entries({
  window: page,
  document: page.document,
  navigator: page.navigator,
  Element: page.Element,
  HTMLElement: page.HTMLElement,
  MutationObserver: page.MutationObserver,
  requestAnimationFrame: page.requestAnimationFrame.bind(page),
  cancelAnimationFrame: page.cancelAnimationFrame.bind(page),
  IS_REACT_ACT_ENVIRONMENT: true,
}))
  Object.defineProperty(globalThis, name, { value, configurable: true });
const { createRoot } = await import('react-dom/client');
const { ListResult } = await import('./result-notice.tsx');

await test('a failure is an alert, and the space below the list stays after the message', (t) => {
  t.mock.getter(
    page.HTMLElement.prototype,
    'offsetHeight',
    function (this: {
      readonly role: string | null;
      readonly style: { readonly height: string };
    }) {
      return this.role ? 90 : Number.parseInt(this.style.height || '0');
    },
  );
  const place = document.body.appendChild(document.createElement('div'));
  const root = createRoot(place);
  t.after(() => act(() => root.unmount()));
  const show = (props: Partial<ComponentProps<typeof ListResult>>) =>
    act(() =>
      root.render(
        createElement(ListResult, { endsList: true, onDismiss() {}, ...props }),
      ),
    );
  const said = (role: string) =>
    document.querySelector(`[role="${role}"]`)?.textContent;
  const space = () => {
    const end = place.querySelector('div');
    return end?.hidden ? 'none' : end?.style.height;
  };
  show({});
  assert.equal(space(), 'none');
  show({ failure: 'Not revoked.' });
  assert.equal(said('alert'), 'Not revoked.');
  assert.equal(space(), '90px');
  show({ notice: 'Revoked.' });
  assert.equal(said('alert'), undefined);
  assert.equal(said('status'), 'Revoked.');
  show({});
  assert.equal(space(), '90px');
  show({ endsList: false, notice: 'Saved.' });
  assert.equal(place.childElementCount, 0);
});
