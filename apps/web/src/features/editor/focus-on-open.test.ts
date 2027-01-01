import assert from 'node:assert/strict';
import test from 'node:test';
import { Window } from 'happy-dom';
import { act, createElement } from 'react';
import { MemoryRouter, useNavigate } from 'react-router';
import { useFocusOnOpen } from './focus-on-open.ts';

const page = new Window({ url: 'https://notes.example' });
for (const [name, value] of Object.entries({
  window: page,
  document: page.document,
  navigator: page.navigator,
  IS_REACT_ACT_ENVIRONMENT: true,
}))
  Object.defineProperty(globalThis, name, { value, configurable: true });
const { createRoot } = await import('react-dom/client');

type Shown = { readonly focusText: boolean; readonly blocked: boolean };

/** A note that opens while a row of the sidebar has the focus. */
async function openNote(first: Shown, touch = false) {
  Object.defineProperty(page, 'matchMedia', {
    value: () => ({ matches: touch }),
    configurable: true,
  });
  document.body.innerHTML = '<button id="row"></button><input id="field">';
  document.getElementById('row')?.focus();
  let focused = 0;
  let open: () => unknown = () => {};
  const view = {
    current: {
      focus: () => {
        focused += 1;
      },
    },
  };
  function Note({ focusText, blocked }: Shown): null {
    const navigate = useNavigate();
    open = () => navigate('/');
    useFocusOnOpen(view, focusText, blocked);
    return null;
  }
  const root = createRoot(document.createElement('div'));
  const show = (shown: Shown) =>
    act(async () =>
      root.render(
        createElement(MemoryRouter, null, createElement(Note, shown)),
      ),
    );
  await show(first);
  return {
    show,
    count: () => focused,
    openAgain: () => act(async () => open()),
  };
}

await test('a note from the search takes the focus, also when it is open', async () => {
  const note = await openNote({ focusText: true, blocked: false });
  assert.equal(note.count(), 1);
  await note.show({ focusText: true, blocked: true });
  await note.show({ focusText: true, blocked: false });
  assert.equal(note.count(), 1);
  await note.openAgain();
  assert.equal(note.count(), 2);
});

await test('the focus waits until the note takes input', async () => {
  const note = await openNote({ focusText: true, blocked: true });
  assert.equal(note.count(), 0);
  await note.show({ focusText: true, blocked: false });
  assert.equal(note.count(), 1);
});

await test('the focus stays with a control that the person moved to', async () => {
  const note = await openNote({ focusText: true, blocked: true });
  document.getElementById('field')?.focus();
  await note.show({ focusText: true, blocked: false });
  assert.equal(note.count(), 0);
});

await test('another way to open a note, or a touch screen, moves no focus', async () => {
  const link = await openNote({ focusText: false, blocked: false });
  assert.equal(link.count(), 0);
  const touch = await openNote({ focusText: true, blocked: false }, true);
  assert.equal(touch.count(), 0);
});
