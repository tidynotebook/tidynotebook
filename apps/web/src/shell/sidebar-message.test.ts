import assert from 'node:assert/strict';
import test from 'node:test';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { SidebarMessage } from './sidebar-message.tsx';

const message = (props: Partial<Parameters<typeof SidebarMessage>[0]>) =>
  renderToStaticMarkup(
    createElement(SidebarMessage, { children: 'No notes yet.', ...props }),
  );

await test('a message in the sidebar has the side space of the rows around it', () => {
  assert.match(message({}), /class="[^"]*\bpx-2 narrow-coarse:px-3\b/);
});

await test('a screen reader says a problem at once, and other words only when they are live', () => {
  assert.match(message({ tone: 'problem' }), /role="alert"/);
  assert.match(message({ tone: 'problem' }), /text-danger/);
  assert.match(message({ live: true }), /role="status"/);
  assert.doesNotMatch(message({}), /role=/);
});
