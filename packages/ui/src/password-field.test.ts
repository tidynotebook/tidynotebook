/** The eye of a password field shows and hides the value in its place. */
import assert from 'node:assert/strict';
import test from 'node:test';
import { Window } from 'happy-dom';
import { act, createElement } from 'react';
import { createRoot } from 'react-dom/client';
import { TextField } from './controls.tsx';

const window = new Window();
Object.assign(globalThis, {
  window,
  document: window.document,
  Event: window.Event,
  HTMLElement: window.HTMLElement,
  HTMLInputElement: window.HTMLInputElement,
  IS_REACT_ACT_ENVIRONMENT: true,
});

async function open(t: test.TestContext, props: object) {
  const place = document.createElement('form');
  document.body.append(place);
  const root = createRoot(place);
  await act(() =>
    root.render(
      createElement(TextField, {
        id: 'secret',
        label: 'New password',
        value: 'correct horse',
        onChange: () => undefined,
        ...props,
      }),
    ),
  );
  t.after(async () => {
    await act(() => root.unmount());
    place.remove();
  });
  const field = place.querySelector('input');
  assert.ok(field);
  const send = () =>
    act(() => place.dispatchEvent(new Event('submit', { cancelable: true })));
  return { field, eye: place.querySelector('button'), send };
}

await test('the eye shows and hides the password', async (t) => {
  const { field, eye } = await open(t, {
    inputType: 'password',
    autoComplete: 'new-password',
  });
  assert.ok(eye);
  assert.equal(eye.type, 'button');
  assert.equal(field.type, 'password');
  assert.equal(eye.getAttribute('aria-label'), 'Show the new password');
  await act(() => eye.click());
  assert.equal(field.type, 'text');
  assert.equal(eye.getAttribute('aria-label'), 'Hide the new password');
  assert.equal(field.getAttribute('autocomplete'), 'new-password');
  assert.equal(field.getAttribute('autocapitalize'), 'none');
  assert.equal(field.getAttribute('spellcheck'), 'false');
  await act(() => eye.click());
  assert.equal(field.type, 'password');
});

await test('a press on the eye leaves the focus in the field', async (t) => {
  const { eye } = await open(t, { inputType: 'password' });
  assert.ok(eye);
  const press = document.createEvent('MouseEvents');
  press.initEvent('mousedown', true, true);
  await act(() => eye.dispatchEvent(press));
  assert.equal(press.defaultPrevented, true);
});

await test('the eye is there in an empty field, and only for a password', async (t) => {
  assert.ok((await open(t, { inputType: 'password', value: '' })).eye);
  assert.equal((await open(t, { inputType: 'text' })).eye, null);
});

await test('a shown password hides when the form is sent', async (t) => {
  const { field, eye, send } = await open(t, { inputType: 'password' });
  await act(() => eye?.click());
  assert.equal(field.type, 'text');
  await send();
  assert.equal(field.type, 'password');
});
