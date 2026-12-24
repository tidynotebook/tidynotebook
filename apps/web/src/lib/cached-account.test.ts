import assert from 'node:assert/strict';
import test from 'node:test';
import {
  findThemeFamily,
  readThemeFile,
  themeFileText,
} from '@tidynotebook/ui';
import { readCachedAccount } from './cached-account.ts';
import { importedFamilies, themeImportBody } from './imported-themes.ts';

await test('an offline account keeps its last saved task sort choices', () => {
  const accountId = 'account';
  const listSorts = { inbox: 'title-asc', today: 'priority-desc' };
  const cached = readCachedAccount(
    JSON.stringify({
      accountId,
      preferences: { appearance: 'system', tasks: { listSorts } },
    }),
  );

  assert.equal(cached?.accountId, accountId);
  assert.deepEqual(cached?.preferences.tasks?.listSorts, listSorts);
});

await test('an offline start opens the notes of an account that needed consent', () => {
  const cached = readCachedAccount(
    JSON.stringify({
      accountId: 'account',
      preferences: { appearance: 'system' },
      consentRequired: true,
    }),
  );
  assert.equal(cached?.consentRequired, false);
});

await test('an offline account keeps its imported themes and offers no forged one', () => {
  const family = findThemeFamily('nord');
  assert.ok(family !== null);
  const read = readThemeFile(themeFileText(family));
  assert.ok(read.ok);
  const good = { themeId: 'good', ...themeImportBody(read.theme) };
  const themesOf = (themes: unknown) =>
    readCachedAccount(
      JSON.stringify({
        accountId: 'account',
        preferences: { appearance: 'system', themes },
      }),
    )?.preferences.themes;

  const cached = themesOf([
    good,
    { themeId: 'x', name: 'Forged', dark: { tokens: {}, syntax: {} } },
    { themeId: 'y', name: 'No palette', dark: 'dark' },
    { name: 'No identifier', dark: good.dark },
    'not a theme',
  ]);
  assert.ok(cached !== undefined);
  assert.deepEqual(cached[0], good);
  assert.deepEqual(
    importedFamilies(cached).map((one) => one.id),
    ['custom-good'],
  );
  assert.deepEqual(themesOf('not a list'), []);
});
