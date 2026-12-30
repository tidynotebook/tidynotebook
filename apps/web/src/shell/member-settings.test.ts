import assert from 'node:assert/strict';
import test, { type TestContext } from 'node:test';
import { Window } from 'happy-dom';
import { act, createElement } from 'react';
import type {
  MemberSettingsSource,
  SettingsAnswer,
} from '../lib/member-settings.ts';
import { signOutKeepingWork, signOutRemovingWork } from '../pwa/sign-out.ts';
import { useMemberSettings, type MemberSettings } from './member-settings.ts';

const page = new Window({ url: 'https://notes.example.test/' });
for (const [name, value] of Object.entries({
  window: page,
  document: page.document,
  localStorage: page.localStorage,
  Event: page.Event,
  IS_REACT_ACT_ENVIRONMENT: true,
}))
  Object.defineProperty(globalThis, name, { value, configurable: true });
const { createRoot } = await import('react-dom/client');

const key = 'notesapp.templates:a:one';

/** A page with the setting, whose server answers when the test says so. */
async function openPage(t: TestContext) {
  t.mock.method(globalThis, 'fetch', () => Promise.reject(new TypeError()));
  page.localStorage.clear();
  page.localStorage.setItem('notesapp.open-account', 'a');
  page.localStorage.setItem('notesapp.cached-account', '{"accountId":"a"}');
  const asked = {
    read: Promise.withResolvers<SettingsAnswer<string>>(),
    write: Promise.withResolvers<SettingsAnswer<string>>(),
  };
  const source: MemberSettingsSource<string> = {
    name: 'templates',
    read: () => asked.read.promise,
    write: () => asked.write.promise,
    encode: (settings) => settings,
    decode: (text) => text,
    refusal: () => 'refused',
  };
  const shown: { value: MemberSettings<string> | null } = { value: null };
  function Page(): null {
    shown.value = useMemberSettings(source, 'a', 'one');
    return null;
  }
  const holder = page.document.createElement('div');
  // @ts-expect-error The document of the test is no document of the browser.
  const root = createRoot(holder);
  await act(async () => root.render(createElement(Page)));
  t.after(() => act(async () => root.unmount()));
  const answer = (kind: 'read' | 'write') =>
    act(async () => {
      asked[kind].resolve({ kind: 'stored', settings: 'Secret' });
    });
  return { shown, answer };
}

await test('the device keeps the answer for its account', async (t) => {
  const { answer } = await openPage(t);
  await answer('read');
  assert.equal(page.localStorage.getItem(key), 'Secret');
});

for (const [name, signOut] of [
  ['removes', () => signOutRemovingWork(null, 'a')],
  ['keeps', () => signOutKeepingWork(null)],
] as const)
  for (const kind of ['read', 'write'] as const)
    await test(`a late answer to a ${kind} does not come back after a sign-out that ${name} the work`, async (t) => {
      const { shown, answer } = await openPage(t);
      if (kind === 'write')
        await act(async () => {
          void shown.value?.save(() => 'Secret');
        });
      await signOut();
      await answer(kind);
      assert.equal(page.localStorage.getItem(key), null);
    });

type Layout = { readonly folder: string; readonly format: string };

/** A page with a folder and a format, whose server answers in order. */
async function openLayout(t: TestContext) {
  page.localStorage.clear();
  const written: Layout[] = [];
  const answers: ((ok: boolean) => void)[] = [];
  const stored = { folder: 'Old', format: 'YYYY' };
  const source: MemberSettingsSource<Layout> = {
    name: 'daily-notes',
    read: () => Promise.resolve({ kind: 'stored', settings: stored }),
    write: (_, settings) => {
      written.push(settings);
      return new Promise((resolve) =>
        answers.push((ok) =>
          resolve(
            ok
              ? { kind: 'stored', settings }
              : { kind: 'refused', status: 500, error: null },
          ),
        ),
      );
    },
    encode: () => '',
    decode: () => null,
    refusal: () => 'refused',
  };
  const shown: { value: MemberSettings<Layout> | null } = { value: null };
  function Page(): null {
    shown.value = useMemberSettings(source, 'a', 'one');
    return null;
  }
  const holder = page.document.createElement('div');
  // @ts-expect-error The document of the test is no document of the browser.
  const root = createRoot(holder);
  await act(async () => root.render(createElement(Page)));
  t.after(() => act(async () => root.unmount()));
  const problems: (string | null)[] = [];
  const change = (part: Partial<Layout>) =>
    act(async () => {
      void shown.value
        ?.save((now) => ({ ...now, ...part }))
        .then((problem) => problems.push(problem));
    });
  const answer = (ok: boolean) => act(async () => answers.shift()?.(ok));
  const settings = () =>
    shown.value?.settings.status === 'ready'
      ? shown.value.settings.settings
      : null;
  return { change, answer, settings, written, problems };
}

await test('two changes that cross each other each state their own failure', async (t) => {
  const { change, answer, settings, problems } = await openLayout(t);
  await change({ format: 'DD' });
  await change({ folder: 'New' });
  assert.deepEqual(settings(), { folder: 'New', format: 'DD' });
  await answer(false);
  assert.deepEqual(settings(), { folder: 'New', format: 'YYYY' });
  await answer(false);
  assert.deepEqual(settings(), { folder: 'Old', format: 'YYYY' });
  assert.deepEqual(problems, ['refused', 'refused']);
});

await test('a request does not carry an earlier change that failed', async (t) => {
  const { change, answer, settings, written } = await openLayout(t);
  await change({ format: 'DD' });
  await change({ folder: 'New' });
  await answer(false);
  await answer(true);
  assert.deepEqual(written.at(-1), { folder: 'New', format: 'YYYY' });
  assert.deepEqual(settings(), { folder: 'New', format: 'YYYY' });
});

await test('a request starts from the settings that the server confirmed last', async (t) => {
  const { change, answer, written } = await openLayout(t);
  await change({ folder: 'One' });
  await change({ folder: 'Two' });
  await change({ format: 'DD' });
  for (let i = 0; i < 3; i += 1) await answer(true);
  assert.deepEqual(written, [
    { folder: 'One', format: 'YYYY' },
    { folder: 'Two', format: 'YYYY' },
    { folder: 'Two', format: 'DD' },
  ]);
});
