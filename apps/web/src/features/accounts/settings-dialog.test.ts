import assert from 'node:assert/strict';
import test from 'node:test';
import { Window } from 'happy-dom';
import { act, createElement } from 'react';

const window = new Window({ url: 'http://localhost/' });
const matchMedia = () => ({
  matches: false,
  addEventListener: () => {},
  removeEventListener: () => {},
});
Object.assign(window, { matchMedia });
Object.assign(globalThis, {
  window,
  document: window.document,
  Element: window.Element,
  Event: window.Event,
  HTMLElement: window.HTMLElement,
  MutationObserver: window.MutationObserver,
  matchMedia,
  requestAnimationFrame: () => 0,
  cancelAnimationFrame: () => {},
  getComputedStyle: window.getComputedStyle.bind(window),
  IS_REACT_ACT_ENVIRONMENT: true,
});
const { createRoot } = await import('react-dom/client');
const { DialogBody } = await import('@tidynotebook/ui');
const { SettingsDialog } = await import('./settings-dialog.tsx');

await test('the description of a dialog keeps its height, and the form gives way', (t) => {
  const root = createRoot(document.createElement('div'));
  t.after(() => act(() => root.unmount()));
  act(() =>
    root.render(
      createElement(SettingsDialog, {
        open: true,
        onClose: () => {},
        title: 'Add channel',
        titleId: 'channel',
        description: 'Get task reminders.',
        children: createElement(DialogBody, { children: 'The form' }),
      }),
    ),
  );
  const [text, form] = document.querySelectorAll('.ui-scroll-region');
  assert.equal(text?.textContent, 'Get task reminders.');
  assert.ok(text.classList.contains('shrink-0'));
  assert.ok(!text.classList.contains('shrink-9999'));
  assert.equal(form?.textContent, 'The form');
  assert.ok(form.classList.contains('shrink-9999'));
});
