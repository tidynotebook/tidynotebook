import assert from 'node:assert/strict';
import test from 'node:test';
import {
  defaultDisplayPreferences,
  type DisplayPreferences,
} from '@tidynotebook/core';
import {
  displayProperties,
  displaySync,
  keptDisplay,
} from './display-settings.ts';

const sized = (textSize: number): DisplayPreferences => ({
  ...defaultDisplayPreferences,
  textSize,
});

await test('a larger text keeps the count of characters in a line', () => {
  assert.deepEqual(displayProperties(defaultDisplayPreferences), {
    '--text-note': '1rem',
    '--container-note': '40rem',
    '--typeface-note': 'var(--font-sans)',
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

await test('quick choices send the first and the last one only', async () => {
  const sent: number[] = [];
  const answers: (() => void)[] = [];
  const problems: (string | null)[] = [];
  const sync = displaySync(
    () => {},
    (message) => problems.push(message),
    (display) => {
      sent.push(display.textSize);
      return new Promise((resolve) => {
        answers.push(() => resolve(undefined));
      });
    },
    () => true,
  );
  for (const size of [17, 18, 19]) sync.choose(sized(size));
  assert.deepEqual(sent, [17]);
  answers[0]?.();
  await new Promise(setImmediate);
  assert.deepEqual(sent, [17, 19]);
  assert.deepEqual(problems, []);
  answers[1]?.();
  await new Promise(setImmediate);
  assert.equal(problems.length, 1);
  assert.match(problems[0] ?? '', /not on your account yet/);
});
