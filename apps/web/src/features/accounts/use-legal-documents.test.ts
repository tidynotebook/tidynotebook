/** The links to the documents of the installation do not wait for ever. */
import assert from 'node:assert/strict';
import test from 'node:test';
import { Window } from 'happy-dom';
import { act, createElement } from 'react';
import { useLegalDocuments } from './use-legal-documents.ts';

const page = new Window({ url: 'https://notes.example.test/' });
for (const [name, value] of Object.entries({
  window: page,
  document: page.document,
  IS_REACT_ACT_ENVIRONMENT: true,
}))
  Object.defineProperty(globalThis, name, { value, configurable: true });
const { createRoot } = await import('react-dom/client');

await test('a server with no answer counts as one that names no documents after a second', async (t) => {
  t.mock.method(globalThis, 'fetch', () => new Promise(() => {}));
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const shown: unknown[] = [];
  function Page(): null {
    shown.push(useLegalDocuments());
    return null;
  }
  // @ts-expect-error The document of the test is no document of the browser.
  const root = createRoot(page.document.createElement('div'));
  t.after(() => act(async () => root.unmount()));
  await act(async () => root.render(createElement(Page)));
  await act(async () => t.mock.timers.tick(999));
  assert.equal(shown.at(-1), undefined);
  await act(async () => t.mock.timers.tick(1));
  assert.equal(shown.at(-1), null);
});
