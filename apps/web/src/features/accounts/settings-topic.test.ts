import assert from 'node:assert/strict';
import test, { type TestContext } from 'node:test';
import { Window } from 'happy-dom';
import { act, createElement } from 'react';
import { listsWaitMs, useWaitsForLists } from './settings-lists-context.ts';
import { SettingsTopic } from './settings-topic.tsx';

const page = new Window({ url: 'https://notes.example.test/' });
for (const [name, value] of Object.entries({
  window: page,
  document: page.document,
  IS_REACT_ACT_ENVIRONMENT: true,
}))
  Object.defineProperty(globalThis, name, { value, configurable: true });
const { createRoot } = await import('react-dom/client');

/** Opens a page with two lists, and gives the lists that wait. */
function openPage(t: TestContext) {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const waiting = new Set<string>();
  function List({ id, isRead }: { readonly id: string; isRead: boolean }) {
    if (useWaitsForLists(id, isRead)) waiting.add(id);
    else waiting.delete(id);
    return null;
  }
  const root = createRoot(document.createElement('div'));
  t.after(() => act(() => root.unmount()));
  const show = (keys: boolean, apps: boolean | null) =>
    act(() =>
      root.render(
        createElement(SettingsTopic, {
          page: undefined,
          children: [
            createElement(List, { key: 'keys', id: 'keys', isRead: keys }),
            apps === null
              ? null
              : createElement(List, { key: 'apps', id: 'apps', isRead: apps }),
          ],
        }),
      ),
    );
  return { waiting, show };
}

await test('the lists of a page show together', (t) => {
  const { waiting, show } = openPage(t);
  show(false, false);
  assert.deepEqual([...waiting], ['keys', 'apps']);
  show(false, true);
  assert.deepEqual([...waiting], ['keys', 'apps']);
  show(true, true);
  assert.deepEqual([...waiting], []);
  // A second read of one list, such as "Try again", hides no other list.
  show(false, true);
  assert.deepEqual([...waiting], []);
});

await test('a list with no answer holds the others for a short time only', (t) => {
  const { waiting, show } = openPage(t);
  show(true, false);
  act(() => t.mock.timers.tick(listsWaitMs - 1));
  assert.deepEqual([...waiting], ['keys', 'apps']);
  act(() => t.mock.timers.tick(1));
  assert.deepEqual([...waiting], []);
});

await test('a list that goes away before its answer does not hold the others', (t) => {
  const { waiting, show } = openPage(t);
  show(true, false);
  assert.ok(waiting.has('keys'));
  show(true, null);
  assert.ok(!waiting.has('keys'));
});
