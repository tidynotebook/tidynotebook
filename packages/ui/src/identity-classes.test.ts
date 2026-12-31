/** A mark with a free colour is readable and visible on each theme. */
import assert from 'node:assert/strict';
import test from 'node:test';
import { ownMarkClassName } from './identity-classes.ts';
import { contrastRatio } from './theme.ts';
import { themes } from './themes/index.ts';

const steps = ['00', '22', '44', '66', '77', '99', 'bb', 'dd', 'ff'];
const colours = steps.flatMap((red) =>
  steps.flatMap((green) => steps.map((blue) => `#${red}${green}${blue}`)),
);
const surfaces = ['background', 'surface', 'surfaceCard'] as const;

await test('the letters have at least 4.5 to 1 on each colour', () => {
  for (const colour of colours) {
    const ink = ownMarkClassName(colour).includes('text-mark-own-light')
      ? '#ffffff'
      : '#000000';
    assert.ok(contrastRatio(ink, colour) >= 4.5, colour);
  }
});

await test('a colour near the surface of a theme has an edge there', () => {
  for (const { appearance, tokens } of themes) {
    const edge =
      appearance === 'light' ? 'ring-mark-pale-edge' : 'ring-mark-deep-edge';
    for (const name of surfaces) {
      assert.ok(contrastRatio(tokens.border, tokens[name]) >= 3);
      for (const colour of colours)
        if (contrastRatio(colour, tokens[name]) < 1.25)
          assert.ok(
            ownMarkClassName(colour).includes(edge),
            `${colour} on ${name} ${tokens[name]}`,
          );
    }
  }
});
