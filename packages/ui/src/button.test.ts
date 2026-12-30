/** A button keeps its words and its width while it works and when it is done. */
import assert from 'node:assert/strict';
import test from 'node:test';
import { createElement, type ComponentProps } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { Button } from './controls.tsx';

const markup = (props: ComponentProps<typeof Button>): string =>
  renderToStaticMarkup(createElement(Button, props, 'Save'));

await test('a busy button is off, keeps its words and names its work', () => {
  const html = markup({ busyText: 'Saving' });
  assert.match(html, / aria-disabled="true"/);
  assert.match(html, / data-busy=""/);
  assert.match(html, / aria-label="Saving"/);
  assert.match(html, />Save</);
  assert.doesNotMatch(html, />Saving</);
});

await test('a busy button can keep the focus, also when its form turns it off', () => {
  for (const disabled of [false, true])
    assert.doesNotMatch(
      markup({ busyText: 'Saving', disabled }),
      / disabled=""/,
    );
});

await test('a button of a page that works keeps the focus, and its name says why', () => {
  const html = markup({ busy: true, disabled: true });
  assert.doesNotMatch(html, / disabled=""/);
  assert.match(html, / aria-disabled="true"/);
  assert.match(html, / data-busy=""/);
  assert.match(html, /aria-label="Save, busy"/);
  assert.match(
    markup({ busy: true, size: 'field' }),
    / aria-label="Save, busy"/,
  );
  assert.match(
    markup({ busy: true, label: 'Save the name' }),
    / aria-label="Save the name, busy"/,
  );
  assert.match(
    markup({ busy: true, busyText: 'Saving' }),
    / aria-label="Saving"/,
  );
});

await test('a busy button has the dim colours, also while it keeps the focus', () => {
  const classes = /class="([^"]*)"/.exec(markup({ busyText: 'Saving' }))?.[1];
  for (const name of [
    'disabled:text-muted',
    'disabled:row-hover-text',
    'forced-colors:data-busy:text-system-gray',
    'data-busy:cursor-progress',
  ])
    assert.ok(classes?.split(' ').includes(name), name);
});

await test('a busy compact button has the dim colours on the part that shows', () => {
  const html = markup({ busyText: 'Saving', compact: true });
  const classes = /<span class="([^"]*)"/.exec(html)?.[1]?.split(' ');
  for (const name of [
    'group-disabled:text-muted',
    'group-disabled:row-hover-text',
    'forced-colors:group-data-busy:text-system-gray',
  ])
    assert.ok(classes?.includes(name), name);
});

await test('a button at rest has no trace of the work', () => {
  assert.equal(markup({ busyText: false, doneText: false }), markup({}));
  assert.match(
    markup({ busyText: false, disabled: true, label: 'Save the name' }),
    / disabled="" aria-label="Save the name"/,
  );
});

await test('the result of a button stands in the width of its words', () => {
  const html = markup({ doneText: 'Saved' });
  assert.match(html, /class="invisible">Save</);
  assert.match(html, /class="absolute[^"]*">Saved</);
  assert.doesNotMatch(html, / disabled=""/);
});
