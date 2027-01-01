import assert from 'node:assert/strict';
import test from 'node:test';
import { Window } from 'happy-dom';
import { act, createElement } from 'react';
import { useActionResult } from './use-action-result.ts';

const page = new Window({ url: 'https://notes.example.test/' });
for (const [name, value] of Object.entries({
  window: page,
  document: page.document,
  IS_REACT_ACT_ENVIRONMENT: true,
}))
  Object.defineProperty(globalThis, name, { value, configurable: true });
const { createRoot } = await import('react-dom/client');

const none = { kind: 'none' };

/** The results of a page, whose open dialog the test changes. */
function openPage() {
  const root = createRoot(document.createElement('div'));
  let result: ReturnType<typeof useActionResult> | undefined;
  function Page({ dialog }: { readonly dialog: { readonly kind: string } }) {
    result = useActionResult(dialog);
    return null;
  }
  const show = (dialog: { readonly kind: string }) =>
    act(async () => root.render(createElement(Page, { dialog })));
  const read = () => {
    assert.ok(result);
    return result;
  };
  return { show, read };
}

await test('a failure of the page waits until an unrelated dialog closes', async () => {
  const { show, read } = openPage();
  await show(none);
  await show({ kind: 'invite' });
  await act(async () => read().fail('Not saved.'));
  assert.equal(read().dialogFailure, '');
  await act(async () => read().leaveDialog());
  await show(none);
  assert.equal(read().page.failure, 'Not saved.');
});

await test('a failure shows in the dialog that asked, while it is open', async () => {
  const { show, read } = openPage();
  const role = { kind: 'role' };
  await show(role);
  await act(async () => read().fail('Not changed.', role));
  assert.equal(read().dialogFailure, 'Not changed.');
  assert.equal(read().page.failure, '');
});

await test('a late failure of a closed dialog shows on the page', async () => {
  const { show, read } = openPage();
  const role = { kind: 'role' };
  await show(role);
  await show({ kind: 'role' });
  assert.equal(read().isOpen(role), false);
  await act(async () => read().fail('Not changed.', role));
  assert.equal(read().dialogFailure, '');
  assert.equal(read().page.failure, 'Not changed.');
});
