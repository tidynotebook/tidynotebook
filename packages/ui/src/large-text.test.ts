import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

const theme = readFileSync(new URL('theme.css', import.meta.url), 'utf8');
const normalTextPx = 16;

/** The lengths of the block that keeps the layout on a phone with large text. */
function fixedLengths(): readonly (readonly [string, number])[] {
  const block = /@variant max-compact \{\s*:root \{([^}]*)\}/.exec(theme)?.[1];
  assert.ok(block, 'The theme has no lengths for a large text size.');
  return [...block.matchAll(/(--[\w-]+): ([\d.]+)px;/g)].map(
    ([, name = '', px]) => [name, Number(px)],
  );
}

await test('the buttons and the spaces of a phone do not grow with the text', () => {
  const names = fixedLengths().map(([name]) => name);
  for (const name of [
    '--spacing',
    '--spacing-header',
    '--spacing-touch-target',
  ])
    assert.ok(names.includes(name), name);
});

await test('the normal text size keeps its layout', () => {
  for (const [name, px] of fixedLengths()) {
    const rem = new RegExp(`\\n  ${name}: ([\\d.]+)rem;`).exec(theme)?.[1];
    assert.equal(Number(rem) * normalTextPx, px, name);
  }
});
