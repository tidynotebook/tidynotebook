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
          void shown.value?.save('Secret');
        });
      await signOut();
      await answer(kind);
      assert.equal(page.localStorage.getItem(key), null);
    });
