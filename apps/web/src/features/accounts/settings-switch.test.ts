import assert from 'node:assert/strict';
import test from 'node:test';
import { Window } from 'happy-dom';
import { act, createElement, useState } from 'react';
import { Switch } from '@tidynotebook/ui';

const page = new Window({ url: 'https://notes.example' });
for (const [name, value] of Object.entries({
  window: page,
  document: page.document,
  navigator: page.navigator,
  IS_REACT_ACT_ENVIRONMENT: true,
}))
  Object.defineProperty(globalThis, name, { value, configurable: true });
const { createRoot } = await import('react-dom/client');

for (const hideLabel of [false, true])
  await test(`a switch keeps the focus while its change is saved, ${hideLabel ? 'with' : 'without'} a hidden label`, async (t) => {
    const changes: boolean[] = [];
    let saved = (): void => {};
    function Setting() {
      const [checked, setChecked] = useState(false);
      const [busy, setBusy] = useState(false);
      saved = () => setBusy(false);
      return createElement(Switch, {
        label: 'Show all',
        hideLabel,
        checked,
        disabled: busy,
        onChange: (next: boolean) => {
          changes.push(next);
          setChecked(next);
          setBusy(true);
        },
      });
    }
    const box = document.body.appendChild(document.createElement('div'));
    const root = createRoot(box);
    t.after(() => act(async () => root.unmount()));
    await act(async () => root.render(createElement(Setting)));
    const button = box.querySelector('button');
    assert.ok(button);
    button.focus();
    await act(async () => button.click());
    assert.equal(button.disabled, false);
    assert.equal(button.getAttribute('aria-disabled'), 'true');
    assert.ok(document.activeElement === button);
    await act(async () => button.click());
    assert.deepEqual(changes, [true], 'a press during the save does nothing');
    await act(async () => saved());
    assert.equal(button.getAttribute('aria-disabled'), 'false');
    await act(async () => button.click());
    assert.deepEqual(changes, [true, false]);
  });
