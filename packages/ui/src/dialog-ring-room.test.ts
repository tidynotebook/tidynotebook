/** A box of a dialog that clips has room for the focus ring of a control. */
import assert from 'node:assert/strict';
import test from 'node:test';
import { Window } from 'happy-dom';
import { act, createElement } from 'react';
import { dialogRingRoom } from './dialog-classes.ts';
import { TextField } from './controls.tsx';
import { Dialog, DialogBody } from './dialog.tsx';
import { Form } from './form.tsx';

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

await test('only the body clips, and it reaches into the inset of the panel', async (t) => {
  const place = document.createElement('div');
  document.body.append(place);
  const root = createRoot(place);
  t.after(() => act(async () => root.unmount()));
  const field = createElement(TextField, {
    id: 'name',
    label: 'Name',
    value: '',
    onChange: () => {},
  });
  const body = createElement(DialogBody, { children: field });
  const form = createElement(Form, { regions: true, children: body });
  await act(async () =>
    root.render(
      createElement(Dialog, {
        open: true,
        onClose: () => {},
        title: 'Edit',
        titleId: 'title',
        children: form,
      }),
    ),
  );
  const clips: string[][] = [];
  for (
    let box = document.getElementById('name')?.parentElement;
    box && box.role !== 'dialog';
    box = box.parentElement
  )
    if (/(^|\s)overflow-/.test(box.className))
      clips.push(box.className.split(/\s+/));
  assert.equal(clips.length, 1);
  for (const part of dialogRingRoom.split(' '))
    assert.ok(clips[0]?.includes(part), part);
});
