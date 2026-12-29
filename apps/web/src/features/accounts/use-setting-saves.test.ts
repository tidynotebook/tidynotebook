/** A choice of Settings that is not saved is named one time, in one place. */
import assert from 'node:assert/strict';
import test, { type TestContext } from 'node:test';
import { Window } from 'happy-dom';
import { act, createElement } from 'react';
import {
  forgetLostSetting,
  loseSetting,
  lostSettings,
} from '../../lib/lost-setting.ts';
import { useSettingSaves } from './use-setting-saves.ts';

const page = new Window({ url: 'https://notes.example.test/' });
for (const [name, value] of Object.entries({
  window: page,
  document: page.document,
  IS_REACT_ACT_ENVIRONMENT: true,
}))
  Object.defineProperty(globalThis, name, { value, configurable: true });
const { createRoot } = await import('react-dom/client');

async function openPage(t: TestContext) {
  forgetLostSetting();
  const answers: ((failure: string | null) => void)[] = [];
  const shown: { value: ReturnType<typeof useSettingSaves<string>> | null } = {
    value: null,
  };
  function Page(): null {
    shown.value = useSettingSaves<string>(
      () => new Promise((resolve) => answers.push(resolve)),
    );
    return null;
  }
  const holder = page.document.createElement('div');
  // @ts-expect-error The document of the test is no document of the browser.
  const root = createRoot(holder);
  await act(async () => root.render(createElement(Page)));
  const close = () => act(async () => root.render(null));
  t.after(() => act(async () => root.unmount()));
  return {
    close,
    problem: () => shown.value?.problem,
    choose: (label: string, choice: string) =>
      act(async () => {
        void shown.value?.choose(label, choice, (now) => now);
      }),
    answer: (failure: string | null) =>
      act(async () => answers.shift()?.(failure)),
  };
}

await test('the page names each choice that is not saved, until its next save', async (t) => {
  const { choose, answer, problem } = await openPage(t);
  await choose('Folder', 'Work');
  await choose('Template', 'Day');
  await answer('Try again.');
  assert.equal(problem(), 'Not saved: Folder. Try again.');
  await answer('Try again.');
  assert.equal(problem(), 'Not saved: Folder, Template. Try again.');
  await choose('Folder', 'Work');
  assert.equal(problem(), 'Not saved: Template. Try again.');
  await answer(null);
  assert.equal(problem(), 'Not saved: Template. Try again.');
  assert.equal(lostSettings(null), '');
});

await test('a choice that fails after its page closed goes to the app', async (t) => {
  const { choose, answer, close } = await openPage(t);
  await choose('Folder', 'Work');
  await close();
  await answer('Try again.');
  assert.equal(lostSettings(null), 'Folder "Work"');
});

await test('a later good save takes back the message of its own setting only', async (t) => {
  const { choose, answer, close } = await openPage(t);
  await choose('Folder', 'AA');
  await choose('Template', 'Day');
  await choose('Folder', 'BB');
  await close();
  await answer('Try again.');
  await answer('Try again.');
  assert.equal(lostSettings(null), 'Folder "AA", Template "Day"');
  await answer(null);
  assert.equal(lostSettings(null), 'Template "Day"');
});

await test('a new choice in a page takes back the message of its setting only', async (t) => {
  const { choose } = await openPage(t);
  loseSetting(null, 'Folder', 'Work');
  loseSetting(null, 'Template', 'Day');
  await choose('Folder', 'Home');
  assert.equal(lostSettings(null), 'Template "Day"');
});
