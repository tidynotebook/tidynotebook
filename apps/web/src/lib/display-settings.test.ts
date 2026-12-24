import assert from 'node:assert/strict';
import test from 'node:test';
import {
  defaultDisplayPreferences,
  type DisplayPreferences,
} from '@tidynotebook/core';
import { displayProperties, keptDisplay } from './display-settings.ts';

const sized = (textSize: number): DisplayPreferences => ({
  ...defaultDisplayPreferences,
  textSize,
});

await test('a larger text keeps the count of characters in a line', () => {
  assert.deepEqual(displayProperties(defaultDisplayPreferences), {
    '--text-note': '1rem',
    '--container-note': '40rem',
    '--font-note': 'var(--font-sans)',
  });
  const large = displayProperties(sized(20));
  assert.equal(large['--text-note'], '1.25rem');
  assert.equal(large['--container-note'], '50rem');
});

await test('a kept value of another shape is no choice', () => {
  assert.equal(keptDisplay(null), null);
  assert.equal(keptDisplay('no json'), null);
  assert.deepEqual(keptDisplay('{"display":{"textSize":18}}'), {
    display: sized(18),
    chosen: false,
  });
});
