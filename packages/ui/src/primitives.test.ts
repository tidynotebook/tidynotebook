import assert from 'node:assert/strict';
import test from 'node:test';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { CheckboxStack } from './page-primitives.tsx';
import { insetClasses, spaceClasses } from './space-classes.ts';
import { listRowClasses } from './list-row-classes.ts';

await test('spacing pairs use the larger inset and gap only on narrow touch screens', () => {
  assert.equal(
    spaceClasses('gap', { fine: 2, coarse: 3 }),
    'gap-2 narrow-coarse:gap-3',
  );
  assert.equal(
    insetClasses({ padX: { fine: 6, coarse: 4 } }).trim(),
    'px-6 narrow-coarse:px-4',
  );
  assert.equal(spaceClasses('gy', 2), 'gap-y-2');
});

await test('menu and tree rows have their own padding, and one under touch', () => {
  for (const density of ['menu', 'tree'] as const) {
    const classes = listRowClasses(density).split(' ');
    assert.ok(classes.includes(`py-${density}-row`));
    assert.ok(classes.includes('coarse:py-touch-row'));
  }
});

await test('stacked checkboxes keep their touch targets apart', () => {
  const html = renderToStaticMarkup(createElement(CheckboxStack, null, 'a'));
  assert.match(html, /class="flex flex-col gap-3 coarse:gap-6 "/);
});
