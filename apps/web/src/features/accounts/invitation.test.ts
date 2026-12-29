import assert from 'node:assert/strict';
import test, { type TestContext } from 'node:test';
import { Window } from 'happy-dom';
import { act, createElement } from 'react';
import { MemoryRouter } from 'react-router';
import { startClient } from '../../app/shown-account.ts';
import { webLogger } from '../../logging.ts';

const origin = 'https://notes.example.test';
const page = new Window({ url: `${origin}/invitation` });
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
const { InvitationPage } = await import('./invitation.tsx');

const token = 'A'.repeat(43);
const password = 'A long word for a test';
const documentsOf = (version: string) => ({
  terms: { url: `/legal/terms?${version}`, version },
  privacy: { url: '/legal/privacy', version: '1' },
});

/** Opens the invitation, and answers each request with `answer`. */
async function open(
  t: TestContext,
  answer: (path: string, body: unknown) => Response | Promise<Response>,
) {
  startClient(origin);
  t.mock.method(webLogger, 'emit', () => {});
  t.mock.method(globalThis, 'fetch', async (input: Request) =>
    answer(
      input.url.slice(origin.length),
      input.method === 'POST' ? await input.json() : null,
    ),
  );
  const host = document.createElement('div');
  document.body.replaceChildren(host);
  const root = createRoot(host);
  const settle = () => new Promise((resolve) => setTimeout(resolve, 30));
  await act(async () => {
    root.render(
      createElement(
        MemoryRouter,
        { initialEntries: [`/invitation#${token}`] },
        createElement(InvitationPage),
      ),
    );
    await settle();
  });
  t.after(() => act(async () => root.unmount()));
  const field = (id: string) => {
    const input = page.document.querySelector<
      InstanceType<typeof page.HTMLInputElement>
    >(`#${id}`);
    assert.ok(input);
    return input;
  };
  return {
    field,
    text: () => document.body.textContent,
    write: (id: string, value: string) =>
      act(async () => {
        const input = field(id);
        Object.getOwnPropertyDescriptor(
          page.HTMLInputElement.prototype,
          'value',
        )?.set?.call(input, value);
        input.dispatchEvent(new page.Event('input', { bubbles: true }));
      }),
    press: (selector: string) =>
      act(async () => {
        const target = document.querySelector<HTMLElement>(selector);
        assert.ok(target);
        target.click();
        await settle();
      }),
  };
}

const problem = (code: string, status: number) =>
  Response.json(
    { type: 'about:blank', title: code, status, code, requestId: 'r' },
    { status, headers: { 'content-type': 'application/problem+json' } },
  );

await test('new documents ask for a new consent and keep the typed text', async (t) => {
  let version = '1';
  const sent: unknown[] = [];
  const form = await open(t, (path, body) => {
    if (path === '/api/registrations/invitation')
      return Response.json({ email: 'ann@example.com' });
    if (path !== '/api/registrations')
      return Response.json({
        newAccountTrialSeconds: null,
        legalDocuments: documentsOf(version),
      });
    sent.push(Reflect.get(Object(body), 'consent'));
    return sent.length === 1
      ? problem('consent_required', 409)
      : problem('storage_unavailable', 503);
  });
  await form.write('invite-password', password);
  await form.write('invite-password-again', password);
  await form.press('#invite-consent');
  version = '2';
  await form.press('button[type=submit]');
  assert.match(form.text(), /Read them again and accept them/);
  assert.equal(form.field('invite-consent').checked, false);
  assert.equal(form.field('invite-password').value, password);
  assert.ok(document.querySelector('a[href="/legal/terms?2"]'));
  await form.press('button[type=submit]');
  assert.equal(sent.length, 1);
  await form.press('#invite-consent');
  await form.press('button[type=submit]');
  assert.deepEqual(sent, [
    { termsVersion: '1', privacyVersion: '1' },
    { termsVersion: '2', privacyVersion: '1' },
  ]);
});

await test('a check mark during the read of new documents does not count for them', async (t) => {
  for (const readFails of [false, true]) {
    const second = Promise.withResolvers<Response>();
    const setup = (version: string) =>
      Response.json({
        newAccountTrialSeconds: null,
        legalDocuments: documentsOf(version),
      });
    const sent: unknown[] = [];
    const form = await open(t, (path, body) => {
      if (path === '/api/registrations/invitation')
        return Response.json({ email: 'ann@example.com' });
      if (path !== '/api/registrations')
        return sent.length === 0 ? setup('1') : second.promise;
      sent.push(body);
      return problem('consent_required', 409);
    });
    await form.write('invite-password', password);
    await form.write('invite-password-again', password);
    await form.press('#invite-consent');
    await form.press('button[type=submit]');
    assert.equal(sent.length, 1);
    if (!form.field('invite-consent').checked)
      await form.press('#invite-consent');
    assert.equal(form.field('invite-consent').checked, true);
    await act(async () => {
      second.resolve(
        readFails ? problem('storage_unavailable', 503) : setup('2'),
      );
      await new Promise((resolve) => setTimeout(resolve, 30));
    });
    assert.equal(form.field('invite-consent').checked, false);
    await form.press('button[type=submit]');
    assert.equal(sent.length, 1);
  }
});

await test('a second try after a lost answer offers the sign-in', async (t) => {
  let tries = 0;
  const form = await open(t, (path) => {
    if (path === '/api/registrations/invitation')
      return Response.json({ email: 'ann@example.com' });
    if (path !== '/api/registrations')
      return Response.json({
        newAccountTrialSeconds: null,
        legalDocuments: null,
      });
    tries += 1;
    return tries === 1
      ? problem('storage_unavailable', 503)
      : problem('invitation_used', 403);
  });
  await form.write('invite-password', password);
  await form.write('invite-password-again', password);
  await form.press('button[type=submit]');
  assert.equal(form.field('invite-password').value, password);
  await form.press('button[type=submit]');
  assert.match(form.text(), /was used already\. Sign in/);
  assert.ok(document.querySelector('a[href="/login"]'));
});

await test('an invitation that does not work says the same for each cause', async (t) => {
  const form = await open(t, (path) =>
    path === '/api/registrations/invitation'
      ? problem('forbidden', 403)
      : Response.json({ newAccountTrialSeconds: null, legalDocuments: null }),
  );
  assert.match(form.text(), /This invitation is not valid\. Ask for a new one/);
});

await test('one press shows the error of each field that is wrong', async (t) => {
  const sent: string[] = [];
  const form = await open(t, (path) => {
    sent.push(path);
    return path === '/api/registrations/invitation'
      ? Response.json({ email: 'ann@example.com' })
      : Response.json({
          newAccountTrialSeconds: null,
          legalDocuments: documentsOf('1'),
        });
  });
  const errors = () =>
    [...document.querySelectorAll('[role=alert]')].map(
      (error) => error.textContent,
    );
  await form.write('invite-password', 'short');
  await form.press('button[type=submit]');
  assert.deepEqual(errors(), [
    'Too short. Use at least 15 characters.',
    'Enter the password again.',
    'Accept the terms and the privacy notice.',
  ]);
  assert.equal(sent.includes('/api/registrations'), false);
});
