import assert from 'node:assert/strict';
import test from 'node:test';
import { configureClient } from '@tidynotebook/api-client';
import { Window } from 'happy-dom';
import { act, createElement } from 'react';
import { showAccount } from '../../app/shown-account.ts';
import { useImport, type ImportRun } from './use-import.ts';

const page = new Window({ url: 'https://notes.example/' });
for (const [name, value] of Object.entries({
  window: page,
  document: page.document,
  IS_REACT_ACT_ENVIRONMENT: true,
}))
  Object.defineProperty(globalThis, name, { value, configurable: true });
const { createRoot } = await import('react-dom/client');

const accountId = 'me';
showAccount({ accountId, confirmed: true, recheck: () => undefined });
const settle = () => act(() => new Promise((done) => setTimeout(done, 20)));

function asksBeforeLeaving(): boolean {
  const event = new page.Event('beforeunload', { cancelable: true });
  page.dispatchEvent(event);
  return event.defaultPrevented;
}

await test('the page asks before it closes only while an import runs', async (t) => {
  configureClient('https://notes.invalid', undefined);
  let end: (answer: Response) => void = () => {};
  t.mock.method(globalThis, 'fetch', (request: Request) =>
    request.url.includes('/files')
      ? Promise.resolve(Response.json({ files: [], nextCursor: null }))
      : new Promise<Response>((resolve) => {
          end = resolve;
        }),
  );
  let run: ImportRun | undefined;
  function Import(): null {
    run = useImport(null, accountId, '10000000-0000-4000-8000-000000000000');
    return null;
  }
  // @ts-expect-error The document of the test is no document of the browser.
  const root = createRoot(page.document.createElement('div'));
  await act(async () => root.render(createElement(Import)));
  const file = Object.assign(new File(['a'], 'a.md'), {
    webkitRelativePath: '',
  });
  await act(async () => run?.read({ files: [file] }));
  await settle();
  const preview = run?.state;
  assert.ok(preview?.step === 'preview');
  assert.equal(asksBeforeLeaving(), false);

  const choices = {
    folder: '',
    newFolder: false,
    sameName: 'keep-both',
  } as const;
  await act(async () => run?.start(preview, choices, false));
  await settle();
  assert.equal(run?.state.step, 'running');
  assert.equal(asksBeforeLeaving(), true);

  end(Response.json({ code: 'storage_full' }, { status: 507 }));
  await settle();
  assert.equal(run?.state.step, 'preview');
  assert.equal(asksBeforeLeaving(), false);
  await act(async () => root.unmount());
});
