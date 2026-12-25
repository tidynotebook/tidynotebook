import assert from 'node:assert/strict';
import test from 'node:test';
import { Window } from 'happy-dom';
import {
  defaultThemeFamilyId,
  findThemeFamily,
  readThemeFile,
  themeFileText,
} from '@tidynotebook/ui';
import { importedPaletteStorageKey } from '../lib/first-paint.ts';
import { themeImportBody } from '../lib/imported-themes.ts';
import { createThemePainter } from './theme-painter.ts';

const page = new Window({ url: 'https://notes.example/' });
for (const [name, value] of Object.entries({
  window: page,
  document: page.document,
}))
  Object.defineProperty(globalThis, name, { value, configurable: true });
const shown = () => page.document.documentElement.getAttribute('data-theme-id');

const nord = findThemeFamily('nord');
assert.ok(nord !== null);
const file = readThemeFile(themeFileText(nord));
assert.ok(file.ok);
const imported = { themeId: 'harbour', ...themeImportBody(file.theme) };
const familyId = 'custom-harbour';

await test('the page keeps an imported theme until the account answers, and leaves it when it is deleted', () => {
  const choice = { familyId, appearance: 'dark' } as const;
  const first = createThemePainter();
  assert.equal(first({ ...choice, themes: [imported] }), familyId);
  assert.equal(shown(), 'custom-harbour-dark');
  assert.notEqual(page.localStorage.getItem(importedPaletteStorageKey), null);

  const next = createThemePainter();
  assert.equal(next({ ...choice, themes: null }), familyId);
  assert.equal(shown(), 'custom-harbour-dark');

  assert.equal(next({ ...choice, themes: [] }), defaultThemeFamilyId);
  assert.equal(page.localStorage.getItem(importedPaletteStorageKey), null);
});

await test('a paint before the account answers does not bring back a theme that a sign-out removed', (t) => {
  const storage = page.localStorage;
  createThemePainter()({ familyId, appearance: 'dark', themes: [imported] });
  const swap = (value: unknown) =>
    Object.defineProperty(page, 'localStorage', { value, configurable: true });
  t.after(() => swap(storage));
  swap({
    // Another tab signs out directly after this read.
    getItem: (key: string) => {
      const value = storage.getItem(key);
      if (key === importedPaletteStorageKey) storage.removeItem(key);
      return value;
    },
    setItem: (key: string, value: string) => storage.setItem(key, value),
    removeItem: (key: string) => storage.removeItem(key),
  });
  const paint = createThemePainter();
  assert.equal(paint({ familyId, appearance: 'dark', themes: null }), familyId);
  assert.equal(storage.getItem(importedPaletteStorageKey), null);
});

await test('a choice paints its appearance and its family', () => {
  const paint = createThemePainter();
  assert.equal(
    paint({ themes: [], familyId: 'github', appearance: 'light' }),
    'github',
  );
  assert.equal(
    page.document.documentElement.getAttribute('data-theme'),
    'light',
  );
});

await test('the accent of this device stays over the theme that it was kept for', () => {
  page.localStorage.setItem(
    'notesapp.display',
    '{"accents":{"github-light":{"--notes-focus":"#123456"}}}',
  );
  const paint = createThemePainter();
  const focus = () =>
    page.document.documentElement.style.getPropertyValue('--notes-focus');
  paint({ themes: [], familyId: 'github', appearance: 'light' });
  assert.equal(focus(), '#123456');
  paint({ themes: [], familyId: 'github', appearance: 'dark' });
  assert.notEqual(focus(), '#123456');
});
