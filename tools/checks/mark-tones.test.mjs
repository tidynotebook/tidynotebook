/** Each tone of a mark names the variable that its class paints. */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { markToneVariable } from '../../packages/ui/src/mark-tone-variable.ts';

const css = readFileSync(
  new URL('../../packages/ui/src/theme.css', import.meta.url),
  'utf8',
);

for (const [tone, variable] of Object.entries(markToneVariable))
  await test(`the picker reads the colour of the tone ${tone}`, () => {
    assert.ok(
      css.includes(
        tone === 'neutral'
          ? `--color-active: var(${variable},`
          : `--color-mark-${tone}: var(${variable});`,
      ),
    );
  });
