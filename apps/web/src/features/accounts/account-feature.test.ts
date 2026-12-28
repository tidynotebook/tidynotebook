import assert from 'node:assert/strict';
import test from 'node:test';
import { Window } from 'happy-dom';
import { act, createElement, type ReactElement } from 'react';
import { MemoryRouter } from 'react-router';
import { keepSetupStatus } from '../../lib/sign-in-start.ts';

const page = new Window({ url: 'https://notes.example.test/forgot-password' });
for (const [name, value] of Object.entries({
  window: page,
  document: page.document,
  navigator: page.navigator,
  localStorage: page.localStorage,
  HTMLElement: page.HTMLElement,
  Event: page.Event,
  IS_REACT_ACT_ENVIRONMENT: true,
}))
  Object.defineProperty(globalThis, name, { value, configurable: true });
const { createRoot } = await import('react-dom/client');
const { AccountFeature } = await import('./account-feature.tsx');

const settle = () => new Promise((resolve) => setTimeout(resolve, 30));
const setupStatus = {
  initialized: true,
  setupCodeRequired: false,
  openRegistration: true,
  passwordReset: true,
  legalDocuments: null,
  googleSignIn: false,
  googleAccountButton: null,
  newAccountTrialSeconds: null,
  turnstileSiteKey: null,
  analytics: null,
  errorReports: false,
};

/** Opens the page of a feature that shows one field. */
async function open() {
  const host = document.createElement('div');
  document.body.replaceChildren(host);
  const root = createRoot(host);
  const children = (): ReactElement => createElement('input');
  await act(async () => {
    root.render(
      createElement(
        MemoryRouter,
        null,
        createElement(AccountFeature, { feature: 'passwordReset', children }),
      ),
    );
  });
  return { host, close: () => act(async () => root.unmount()) };
}

await test('a form that a person uses stays when the read behind it fails', async (t) => {
  t.mock.method(globalThis, 'fetch', async () => {
    await settle();
    return Response.json({}, { status: 503 });
  });
  keepSetupStatus(setupStatus);
  const { host, close } = await open();
  const field = host.querySelector('input');
  assert.ok(field);
  field.value = 'maya@example.com';
  await act(async () => {
    await settle();
    await settle();
  });
  assert.equal(host.querySelector('input'), field);
  assert.equal(field.value, 'maya@example.com');
  await close();
});

await test('with no earlier answer, a failed read offers a new try in the same frame', async (t) => {
  let fails = true;
  t.mock.method(globalThis, 'fetch', async () => {
    await settle();
    return fails
      ? Response.json({}, { status: 503 })
      : Response.json(setupStatus);
  });
  keepSetupStatus({ ...setupStatus, initialized: false });
  const { host, close } = await open();
  await act(async () => {
    await settle();
    await settle();
  });
  const again = host.querySelector('button');
  assert.equal(again?.textContent, 'Try again');
  again.focus();
  const alert = host.querySelector('[role=alert]');
  assert.ok(alert);
  await act(async () => again.click());
  assert.equal(host.querySelector('[role=alert]'), alert);
  assert.equal(again.getAttribute('aria-disabled'), 'true');
  await act(async () => {
    await settle();
    await settle();
  });
  // The second failure is a new message for a screen reader.
  assert.notEqual(host.querySelector('[role=alert]'), alert);
  assert.equal(document.activeElement, again);
  fails = false;
  await act(async () => again.click());
  await act(async () => {
    await settle();
    await settle();
  });
  assert.ok(host.querySelector('input'));
  await close();
});

await test('no form shows from an earlier answer while a session still ends', async (t) => {
  t.mock.method(globalThis, 'fetch', async () => {
    await settle();
    return Response.json({}, { status: 503 });
  });
  keepSetupStatus(setupStatus);
  page.localStorage.setItem('notesapp.open-account', 'ends');
  const { host, close } = await open();
  assert.equal(host.querySelector('input'), null);
  page.localStorage.removeItem('notesapp.open-account');
  await close();
});
