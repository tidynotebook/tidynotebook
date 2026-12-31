/** A box of a dialog that clips has room for the focus ring of a control. */
import assert from 'node:assert/strict';
import test from 'node:test';
import { Window } from 'happy-dom';
import { act, createElement } from 'react';
import { dialogRingRoom } from './dialog-classes.ts';
import { TextField } from './controls.tsx';
import { Dialog, DialogBody } from './dialog.tsx';
import { Form } from './form.tsx';
import { Stack } from './primitives.tsx';

const window = new Window();
Object.assign(globalThis, {
  window,
  document: window.document,
  Element: window.Element,
  Event: window.Event,
  HTMLElement: window.HTMLElement,
  HTMLInputElement: window.HTMLInputElement,
  Node: window.Node,
  getComputedStyle: window.getComputedStyle.bind(window),
  matchMedia: () => ({
    matches: false,
    addEventListener: () => {},
    removeEventListener: () => {},
  }),
  IS_REACT_ACT_ENVIRONMENT: true,
});
Object.assign(window, { matchMedia });
const { createRoot } = await import('react-dom/client');

const field = createElement(TextField, {
  id: 'name',
  label: 'Name',
  value: '',
  onChange: () => {},
});
const body = createElement(DialogBody, { children: field });
const wrappers = {
  form: createElement(Form, { regions: true, children: body }),
  'form with a clip': createElement(Form, {
    regions: true,
    className: 'overflow-hidden',
    children: body,
  }),
  stack: createElement(Stack, { fill: true, children: body }),
};

// `tools/checks/dialog-ring-room.test.mjs` holds the rule for these marks.
for (const [name, children] of Object.entries(wrappers))
  await test(`the body has room for a ring in a ${name}`, async (t) => {
    const place = document.createElement('div');
    document.body.append(place);
    const root = createRoot(place);
    t.after(() => act(async () => root.unmount()));
    await act(async () =>
      root.render(
        createElement(Dialog, {
          open: true,
          onClose: () => {},
          title: 'Edit',
          titleId: 'title',
          children,
        }),
      ),
    );
    const clips: Element[] = [];
    for (
      let box = document.getElementById('name')?.parentElement;
      box && box.role !== 'dialog';
      box = box.parentElement
    )
      if (/(^|\s)overflow-/.test(box.className)) clips.push(box);
    const [scroller, ...others] = clips;
    assert.ok(scroller);
    assert.ok(scroller.matches('.ui-scroll-region[data-ring-room]'));
    for (const part of dialogRingRoom.split(' '))
      assert.ok(scroller.classList.contains(part), part);
    assert.ok(others.length > 0);
    for (const box of others)
      assert.ok(
        box.matches(
          '[data-dialog-inset] :has([data-ring-room]):not(.ui-scroll-region)',
        ),
      );
  });
