import assert from 'node:assert/strict';
import test from 'node:test';
import { Window } from 'happy-dom';
import {
  defaultDisplayPreferences,
  type DisplayPreferences,
} from '@tidynotebook/core';
import { defaultThemeFor, themeFamilies } from '@tidynotebook/ui';
import {
  accentProperties,
  displayProperties,
  displayStorageKey,
  followedDisplay,
  keptDisplay,
  paintChange,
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
    '--spacing-tree-row': 'calc(1 * var(--spacing))',
    '--spacing-list-row': 'calc(2 * var(--spacing))',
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
    spacingChosen: false,
  });
});

await test('a device follows the account for what it did not choose', () => {
  const kept: DisplayPreferences = {
    ...sized(20),
    accent: 'plum',
    listSpacing: 'compact',
  };
  const stored: DisplayPreferences = {
    ...sized(18),
    accent: 'blue',
    listSpacing: 'roomy',
  };
  const follow = (
    chosen: boolean,
    accentChosen: boolean,
    spacingChosen = false,
  ) =>
    followedDisplay(
      { display: kept, chosen, accentChosen, spacingChosen },
      stored,
    );
  assert.deepEqual(followedDisplay(null, stored), stored);
  assert.deepEqual(follow(false, false), stored);
  assert.deepEqual(follow(true, false), {
    ...kept,
    accent: 'blue',
    listSpacing: 'roomy',
  });
  assert.deepEqual(follow(false, true), { ...stored, accent: 'plum' });
  assert.deepEqual(follow(false, false, true), {
    ...stored,
    listSpacing: 'compact',
  });
});

await test('the kept accent holds only the colours that it changes', () => {
  const theme = defaultThemeFor('light');
  assert.deepEqual(accentProperties(theme, 'theme'), {});
  const blue = accentProperties(theme, 'blue');
  assert.ok('--notes-accent-fill' in blue && '--notes-focus' in blue);
  assert.ok(!('--notes-bg' in blue));
  assert.equal(blue['--notes-info-text'], theme.tokens.accentText);
});

await test('only an accent that changes the theme sets the colour of a note', () => {
  const page = new Window({ url: 'https://notes.example/' });
  Object.defineProperty(globalThis, 'window', {
    value: page,
    configurable: true,
  });
  const family = themeFamilies[0];
  const theme = family?.variants[0];
  assert.ok(family !== undefined && theme !== undefined);
  const root = page.document.documentElement;
  root.dataset['themeId'] = theme.id;
  const info = () => root.style.getPropertyValue('--notes-info-text');
  assert.ok(paintChange(defaultDisplayPreferences, { textSize: 20 }, family));
  assert.equal(root.style.getPropertyValue('--text-note'), '1.25rem');
  assert.equal(info(), '');
  assert.ok(paintChange(defaultDisplayPreferences, { accent: 'plum' }, family));
  assert.equal(info(), theme.tokens.accentText);
  assert.ok(
    paintChange(defaultDisplayPreferences, { accent: 'theme' }, family),
  );
  assert.equal(info(), '');
});

await test('a tab that shows an old choice keeps the choice of another tab', () => {
  const page = new Window({ url: 'https://notes.example/' });
  Object.defineProperty(globalThis, 'window', {
    value: page,
    configurable: true,
  });
  const family = themeFamilies[0];
  assert.ok(family !== undefined);
  const before = { ...sized(16), accent: 'theme' };
  assert.ok(paintChange(before, { accent: 'plum' }, family));
  assert.ok(paintChange(before, { textSize: 20 }, family));
  assert.deepEqual(
    keptDisplay(page.localStorage.getItem(displayStorageKey))?.display,
    { ...sized(20), accent: 'plum' },
  );
});
