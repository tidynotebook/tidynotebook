import assert from 'node:assert/strict';
import test from 'node:test';
import { defaultDisplayPreferences } from './display-preferences.ts';
import {
  changedDisplayPreferences,
  displayPreferencesOf,
} from './read-display-preferences.ts';

await test('a stored value keeps each member that this release knows', () => {
  assert.deepEqual(displayPreferencesOf({}), defaultDisplayPreferences);
  assert.deepEqual(displayPreferencesOf(null), defaultDisplayPreferences);
  assert.deepEqual(
    displayPreferencesOf({
      textSize: 99,
      lineWidth: 'wide',
      writingFont: 'a later font',
      accent: 'Not a name',
      listSpacing: 'huge',
      later: true,
    }),
    { ...defaultDisplayPreferences, lineWidth: 'wide' },
  );
});

await test('a change keeps the members that it leaves out', () => {
  const current = {
    textSize: 18,
    lineWidth: 'wide',
    writingFont: 'serif',
    accent: '#236b52',
    listSpacing: 'compact',
  };
  const stored = displayPreferencesOf(current);
  assert.deepEqual(changedDisplayPreferences(stored, { textSize: 20 }), {
    ...current,
    textSize: 20,
  });
  assert.equal(changedDisplayPreferences(stored, { textSize: 18 }), stored);
});

await test('a change with a value that is not valid is refused', () => {
  const current = defaultDisplayPreferences;
  for (const change of [
    { textSize: 13 },
    { textSize: 16.5 },
    { lineWidth: 'huge' },
    { writingFont: 'comic' },
    { accent: '#fff' },
    { accent: 'url(x)' },
    { listSpacing: 'huge' },
  ])
    assert.equal(changedDisplayPreferences(current, change), null);
});
