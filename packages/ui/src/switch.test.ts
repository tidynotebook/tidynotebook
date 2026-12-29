import assert from 'node:assert/strict';
import test from 'node:test';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { Switch } from './choice-controls.tsx';

const html = (checked: boolean | null) =>
  renderToStaticMarkup(
    createElement(Switch, {
      label: 'AI apps can only read',
      hint: 'They cannot change these notes.',
      checked,
      onChange: () => {},
    }),
  );

await test('a switch with a value that is not known shows its words and no value', () => {
  const unknown = html(null);
  assert.match(unknown, /AI apps can only read/);
  assert.match(unknown, /They cannot/);
  assert.match(unknown, /invisible/);
  assert.match(unknown, /aria-disabled="true"/);
  assert.doesNotMatch(unknown, /role="switch"|aria-checked/);
  assert.match(html(true), /role="switch" aria-checked="true"/);
  assert.doesNotMatch(html(false), /invisible/);
});
