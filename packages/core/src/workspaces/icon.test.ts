import assert from 'node:assert/strict';
import test from 'node:test';
import {
  defaultWorkspaceIconColor,
  normalizeWorkspaceIconText,
  readWorkspaceIconColor,
  workspaceIconColors,
  workspaceMark,
  workspaceMonogram,
} from './icon.ts';

await test('the monogram of a name follows one rule for each kind of name', () => {
  const cases: readonly (readonly [string, string])[] = [
    ['Requestly', 'RQ'],
    ['Personal', 'PR'],
    ['Tidy Notebook', 'TN'],
    ['tidy-notebook', 'TN'],
    ['QuickNotes', 'QN'],
    ['  my   work  ', 'MW'],
    ['Aiea', 'AI'],
    ['Q', 'Q'],
    ['Écoles', 'ÉC'],
    ['2026 Plans', '2P'],
    ['Москва', 'МО'],
    ['Δέλτα ομάδα', 'ΔΟ'],
    ['東京チーム', '東'],
    ['فريق', 'ف'],
    ['Team 東京', 'T'],
    ['🚀 Launch', '🚀'],
    ['👩‍👩‍👧 Family', '👩‍👩‍👧'],
    ['#️⃣ Channel', '#️⃣'],
    ['!!!', '!'],
    ['', ''],
  ];
  for (const [name, expected] of cases)
    assert.equal(workspaceMonogram(name), expected, name);
});

await test('the default colour is stable and never neutral', () => {
  const id = '0f5c2c1e-8f63-4f54-8f0e-3c3f1d6b7a10';
  assert.equal(defaultWorkspaceIconColor(id), defaultWorkspaceIconColor(id));
  const seen = new Set(
    Array.from({ length: 60 }, (_, index) =>
      defaultWorkspaceIconColor(`workspace-${String(index)}`),
    ),
  );
  assert.equal(seen.has('neutral'), false);
  assert.equal(seen.size, workspaceIconColors.length - 1);
});

await test('custom letters are one or two letters or digits, or one emoji', () => {
  assert.equal(normalizeWorkspaceIconText(' ab '), 'AB');
  assert.equal(normalizeWorkspaceIconText('7'), '7');
  assert.equal(normalizeWorkspaceIconText('東'), '東');
  assert.equal(normalizeWorkspaceIconText('🇮🇳'), '🇮🇳');
  assert.equal(normalizeWorkspaceIconText('#️⃣'), '#️⃣');
  assert.equal(normalizeWorkspaceIconText('🇮'), null);
  assert.equal(normalizeWorkspaceIconText('é'), 'É');
  assert.equal(normalizeWorkspaceIconText(''), null);
  assert.equal(normalizeWorkspaceIconText('abc'), null);
  assert.equal(normalizeWorkspaceIconText('a!'), null);
  assert.equal(normalizeWorkspaceIconText('🚀🚀'), null);
  assert.equal(normalizeWorkspaceIconText('A🚀'), null);
});

await test('a stored mark replaces only the parts it names', () => {
  const workspace = { workspaceId: 'w', name: 'Personal' };
  const fallback = defaultWorkspaceIconColor('w');
  assert.deepEqual(workspaceMark(workspace), { text: 'PR', color: fallback });
  assert.deepEqual(
    workspaceMark({ ...workspace, icon: { text: 'ME', color: null } }),
    { text: 'ME', color: fallback },
  );
  assert.deepEqual(
    workspaceMark({ ...workspace, icon: { text: null, color: 'rose' } }),
    { text: 'PR', color: 'rose' },
  );
});

await test('a colour is a named one or six hex digits, stored in lower case', () => {
  for (const color of workspaceIconColors)
    assert.equal(readWorkspaceIconColor(color), color);
  assert.equal(readWorkspaceIconColor('#7447A3'), '#7447a3');
  for (const wrong of [
    '',
    'red',
    'Violet',
    '7447a3',
    '#74a',
    '#7447a3ff',
    null,
  ])
    assert.equal(readWorkspaceIconColor(wrong), null);
});

await test('a mark shows a free colour, and the default for an unknown one', () => {
  const workspace = { workspaceId: 'w', name: 'Personal' };
  const colorOf = (color: string) =>
    workspaceMark({ ...workspace, icon: { text: null, color } }).color;
  assert.equal(colorOf('#7447a3'), '#7447a3');
  assert.equal(colorOf('oklch(1 0 0)'), defaultWorkspaceIconColor('w'));
});
