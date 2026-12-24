import assert from 'node:assert/strict';
import test from 'node:test';
import {
  defaultDisplayPreferences,
  type DisplayPreferences,
} from '@tidynotebook/core';
import { defaultThemeFor } from '@tidynotebook/ui';
import {
  accentProperties,
  displayProperties,
  displaySync,
  followedDisplay,
  keptDisplay,
  type DisplayChange,
} from './display-settings.ts';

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
    accentChosen: false,
  });
});

await test('a device follows the account for what it did not choose', () => {
  const kept = { ...sized(20), accent: 'plum' };
  const stored = { ...sized(18), accent: 'blue' };
  const follow = (chosen: boolean, accentChosen: boolean) =>
    followedDisplay({ display: kept, chosen, accentChosen }, stored);
  assert.deepEqual(followedDisplay(null, stored), stored);
  assert.deepEqual(follow(false, false), stored);
  assert.deepEqual(follow(true, false), { ...kept, accent: 'blue' });
  assert.deepEqual(follow(false, true), { ...stored, accent: 'plum' });
});

await test('the kept accent holds only the colours that it changes', () => {
  const theme = defaultThemeFor('light');
  assert.deepEqual(accentProperties(theme, 'theme'), {});
  const blue = accentProperties(theme, 'blue');
  assert.ok('--notes-accent-fill' in blue && '--notes-focus' in blue);
  assert.ok(!('--notes-bg' in blue));
});

/** A queue whose requests answer when the test says so. */
function heldSync() {
  const sent: DisplayChange[] = [];
  const answers: (() => void)[] = [];
  const problems: (string | null)[] = [];
  const choose = displaySync(
    () => {},
    (message) => problems.push(message),
    (change) => {
      sent.push(change);
      return new Promise((resolve) => {
        answers.push(() => resolve(undefined));
      });
    },
  );
  const fail = async (): Promise<void> => {
    answers.shift()?.();
    await new Promise(setImmediate);
  };
  return { sent, problems, choose, fail };
}

await test('the changes between two requests go together', async () => {
  const { sent, problems, choose, fail } = heldSync();
  choose({ textSize: 17 });
  choose({ textSize: 18 });
  choose({ lineWidth: 'wide' });
  choose({ textSize: 19 });
  assert.deepEqual(sent, [{ textSize: 17 }]);
  await fail();
  assert.deepEqual(sent[1], { textSize: 19, lineWidth: 'wide' });
  assert.deepEqual(problems, []);
  await fail();
  assert.equal(problems.length, 1);
  assert.match(problems[0] ?? '', /not on your account yet/);
});

await test('a change that did not arrive goes again with the next one', async () => {
  const { sent, choose, fail } = heldSync();
  choose({ textSize: 18 });
  await fail();
  choose({ accent: 'blue' });
  assert.deepEqual(sent[1], { textSize: 18, accent: 'blue' });
});
