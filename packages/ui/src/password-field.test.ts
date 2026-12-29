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

function open(t: test.TestContext, props: object) {
  const place = document.createElement('form');
  document.body.append(place);
  const root = createRoot(place);
  act(() =>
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
  t.after(() => {
    act(() => root.unmount());
    place.remove();
  });
  const field = place.querySelector('input');
  assert.ok(field);
  const send = () =>
    act(() => {
      place.dispatchEvent(new Event('submit', { cancelable: true }));
    });
  return { field, eye: place.querySelector('button'), send };
}

await test('the eye shows and hides the password', (t) => {
  const { field, eye } = open(t, {
    inputType: 'password',
    autoComplete: 'new-password',
  });
  assert.ok(eye);
  assert.equal(eye.type, 'button');
  assert.equal(field.type, 'password');
  assert.equal(eye.getAttribute('aria-label'), 'Show the new password');
  act(() => eye.click());
  assert.equal(field.type, 'text');
  assert.equal(eye.getAttribute('aria-label'), 'Hide the new password');
  assert.equal(field.getAttribute('autocomplete'), 'new-password');
  assert.equal(field.getAttribute('autocapitalize'), 'none');
  assert.equal(field.getAttribute('spellcheck'), 'false');
  act(() => eye.click());
  assert.equal(field.type, 'password');
});

await test('a press on the eye leaves the focus in the field', (t) => {
  const { eye } = open(t, { inputType: 'password' });
  assert.ok(eye);
  const press = document.createEvent('MouseEvents');
  press.initEvent('mousedown', true, true);
  act(() => {
    eye.dispatchEvent(press);
  });
  assert.equal(press.defaultPrevented, true);
});

await test('the eye is there in an empty field, and only for a password', (t) => {
  assert.ok(open(t, { inputType: 'password', value: '' }).eye);
  assert.equal(open(t, { inputType: 'text' }).eye, null);
});

await test('a shown password hides when the form is sent', (t) => {
  const { field, eye, send } = open(t, { inputType: 'password' });
  act(() => eye?.click());
  assert.equal(field.type, 'text');
  send();
  assert.equal(field.type, 'password');
});

await test('the eye of a second field has its own name', (t) => {
  const { eye } = open(t, { inputType: 'password', label: 'Password again' });
  assert.equal(eye?.getAttribute('aria-label'), 'Show the second password');
});

for (const way of ['the eye', 'a sent form'] as const)
  await test(`${way} keeps each scroll position when the browser moves the field`, (t) => {
    const { field, eye, send } = open(t, { inputType: 'password' });
    if (way === 'a sent form') act(() => eye?.click());
    const page = document.body;
    page.scrollTop = 40;
    const setAttribute = field.setAttribute.bind(field);
    field.setAttribute = (name, value) => {
      setAttribute(name, value);
      page.scrollTop = 90;
    };
    if (way === 'a sent form') send();
    else act(() => eye?.click());
    assert.equal(field.type, way === 'a sent form' ? 'password' : 'text');
    assert.equal(page.scrollTop, 40);
  });
