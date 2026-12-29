/** A form whose page works: the press of Enter waits, and the focus stays. */
import assert from 'node:assert/strict';
import test from 'node:test';
import { Window } from 'happy-dom';
import { act, createElement } from 'react';
import { Button } from './controls.tsx';

const page = new Window({ url: 'https://notes.example.test/' });
for (const [name, value] of Object.entries({
  window: page,
  document: page.document,
  IS_REACT_ACT_ENVIRONMENT: true,
}))
  Object.defineProperty(globalThis, name, { value, configurable: true });
const { createRoot } = await import('react-dom/client');

for (const props of [{ busy: true }, { busyText: 'Saving' }])
  await test(`a button with ${Object.keys(props).join()} keeps the focus and sends no form`, async (t) => {
    let sent = 0;
    const holder = page.document.createElement('div');
    page.document.body.append(holder);
    // @ts-expect-error The document of the test is no document of the browser.
    const root = createRoot(holder);
    t.after(() => act(async () => root.unmount()));
    const show = (now: object) =>
      act(async () =>
        root.render(
          createElement(
            'form',
            {
              onSubmit: (event: { preventDefault: () => void }) => {
                event.preventDefault();
                sent += 1;
              },
            },
            createElement(Button, { type: 'submit', ...now }, 'Save'),
          ),
        ),
      );
    await show({});
    const button = page.document.querySelector('button');
    assert.ok(button);
    button.focus();
    // Enter in a field of the form clicks this button.
    await act(async () => button.click());
    assert.equal(sent, 1);
    await show(props);
    await act(async () => button.click());
    assert.equal(sent, 1);
    assert.equal(page.document.activeElement, button);
    await show({});
    await act(async () => button.click());
    assert.equal(sent, 2);
  });
