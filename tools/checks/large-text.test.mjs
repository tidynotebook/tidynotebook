/** The layout of a phone whose browser has a large text size. */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

const theme = readFileSync(
  new URL('../../packages/ui/src/theme.css', import.meta.url),
  'utf8',
);
const normalTextPx = 16;

/** The lengths in pixels that such a phone keeps, by their names. */
function keptLengths() {
  const block = /@variant max-compact \{\s*:root \{([^}]*)\}/.exec(theme)?.[1];
  assert.ok(block, 'The theme has no lengths for a large text size.');
  return new Map(
    [...block.matchAll(/(--[\w-]+): ([\d.]+)px;/g)].map(([, name, px]) => [
      name,
      Number(px),
    ]),
  );
}

await test('the buttons and the spaces of a phone do not grow with the text', () => {
  const kept = keptLengths();
  for (const name of [
    '--spacing',
    '--spacing-header',
    '--spacing-touch-target',
  ])
    assert.ok(kept.has(name), name);
});

await test('the normal text size keeps its layout', () => {
  for (const [name, px] of keptLengths()) {
    const rem = new RegExp(`\\n  ${name}: ([\\d.]+)rem;`).exec(theme)?.[1];
    assert.equal(Number(rem) * normalTextPx, px, name);
  }
});

const component = (/** @type {string} */ name) =>
  readFileSync(
    new URL(`../../packages/ui/src/${name}`, import.meta.url),
    'utf8',
  );
const remOf = (/** @type {string} */ name) =>
  Number(new RegExp(`\\n  ${name}: ([\\d.]+)rem;`).exec(theme)?.[1]);

await test('a row of choices becomes a list for a large text size only', () => {
  const narrowestPhonePx = 280;
  assert.match(component('choice-controls.tsx'), /max-stacked:grid-flow-row/);
  assert.equal(remOf('--breakpoint-stacked') * normalTextPx, narrowestPhonePx);
});

await test('the mark of a priority grows with the word beside it', () => {
  assert.match(
    component('priority-mark.tsx'),
    /h-priority-mark w-priority-mark/,
  );
  assert.equal(remOf('--height-priority-mark') * normalTextPx, 16);
  assert.equal(remOf('--width-priority-mark') * normalTextPx, 7);
  assert.equal(remOf('--width-priority-label') * normalTextPx, 28);
});
