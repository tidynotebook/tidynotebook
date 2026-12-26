import assert from 'node:assert/strict';
import test from 'node:test';
import { Window } from 'happy-dom';
import { act, createElement } from 'react';
import { useSharedImages } from './use-shared-images.ts';

const page = new Window({ url: 'https://notes.example/' });
for (const [name, value] of Object.entries({
  window: page,
  document: page.document,
  IS_REACT_ACT_ENVIRONMENT: true,
}))
  Object.defineProperty(globalThis, name, { value, configurable: true });
const { createRoot } = await import('react-dom/client');

await test('a refused image holds the note back once, and the next try saves the rest', async () => {
  const files = ['a.png', 'bad.png', 'b.png'].map(
    (name) => new File([name], name),
  );
  const asked: string[] = [];
  const upload = ({ name }: File) => {
    asked.push(name);
    return Promise.resolve(
      name === 'bad.png'
        ? { problem: 'Not valid.', canRetry: false }
        : { name, path: name, revisionId: name },
    );
  };
  let form: ReturnType<typeof useSharedImages> | undefined;
  function Form(): null {
    form = useSharedImages(files);
    return null;
  }
  // @ts-expect-error The document of the test is no document of the browser.
  const root = createRoot(page.document.createElement('div'));
  await act(async () => root.render(createElement(Form)));

  const first = await act(async () => form?.send(upload));
  assert.deepEqual(first, { lost: null, ready: null });
  assert.deepEqual([...(form?.refused.values() ?? [])], ['Not valid.']);

  const second = await act(async () => form?.send(upload));
  assert.deepEqual(
    second?.ready?.map(({ name }) => name),
    ['a.png', 'b.png'],
  );
  assert.deepEqual(asked, ['a.png', 'bad.png', 'b.png']);
  await act(async () => root.unmount());
});
