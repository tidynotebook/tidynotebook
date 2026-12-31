import assert from 'node:assert/strict';
import test from 'node:test';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { HostedPlanActionButton } from './hosted-plan-action.tsx';

const button = (align?: 'start' | 'end' | 'card') =>
  renderToStaticMarkup(
    createElement(HostedPlanActionButton, {
      action: 'seats',
      label: 'Manage seats',
      ...(align && { align }),
    }),
  );

await test('a plan button keeps its side on a phone, except in a card', () => {
  assert.match(button(), /items-end/);
  assert.doesNotMatch(button(), /items-start/);
  assert.match(button('card'), /items-end.*narrow-coarse:items-start/);
  assert.doesNotMatch(button('start'), /items-end/);
});
