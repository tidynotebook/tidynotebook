import assert from 'node:assert/strict';
import test from 'node:test';
import { rawTypeRole } from './check-design-rules.mjs';
import { readUiTypeRoles, uiTypeRoles } from './ui-type-roles.ts';

await test('all declared UI type roles are read in any declaration order', () => {
  const source = `@theme static {
    --text-note: 1rem;
    --text-note-reference: 0.8125rem;
    --text-title--font-weight: 600;
    --text-title--line-height: 1.75rem;
    --text-title: 20px;
    --text-label: 14px;
    --text-label--line-height: 20px;
    --text-label--font-weight: 500;
  }`;
  assert.deepEqual(readUiTypeRoles(source), {
    title: { size: 20, line: 28, weight: 600 },
    label: { size: 14, line: 20, weight: 500 },
  });
  assert.throws(
    () => readUiTypeRoles(`${source}\n@theme static { --text-caption: 13px; }`),
    /Incomplete or invalid UI type role: caption/,
  );
});

await test('UI type roles use at most six sizes and align to the line-height grid', () => {
  const sizes = new Set(Object.values(uiTypeRoles).map(({ size }) => size));
  assert.ok(
    sizes.size <= 6,
    `Expected at most six UI sizes, found ${sizes.size}.`,
  );
  for (const [role, { line }] of Object.entries(uiTypeRoles))
    assert.equal(
      line % 4,
      0,
      `${role} line height must be a multiple of 4 px.`,
    );
});

await test('raw type sizes are refused in whole source and CSS', () => {
  for (const value of [
    'text-xs',
    'text-sm',
    'text-base',
    'text-lg',
    'text-xl',
    ...Array.from({ length: 8 }, (_, i) => `text-${i + 2}xl`),
    'text-[13px]',
    'fontSize: 12',
    'fontSize = 12',
    'font-size: 12px',
  ]) {
    for (const path of [
      'apps/web/src/screen.tsx',
      'packages/ui/src/control.ts',
      'packages/ui/src/control.css',
      'apps/web/src/screen.test.tsx',
    ])
      assert.equal(
        rawTypeRole(path, `/* ${value} */`),
        true,
        `${path}: ${value}`,
      );
    assert.equal(rawTypeRole('packages/ui/src/theme.css', value), false);
  }
});
await test('named roles and the original excluded paths pass', () => {
  assert.equal(
    rawTypeRole(
      'apps/web/src/screen.tsx',
      'text-body text-label font-size-adjust: 1',
    ),
    false,
  );
  for (const path of [
    'apps/web/src/screen.test.ts',
    'apps/docs/src/page.ts',
    'packages/editor/src/widgets.ts',
    'apps/server/src/routes/legal-document.ts',
  ])
    assert.equal(rawTypeRole(path, 'text-sm'), false, path);
});
await test('only the two files of the note text name its typefaces', () => {
  const settings = 'apps/web/src/features/accounts/note-text-settings.tsx';
  const display = 'apps/web/src/lib/display-settings.ts';
  const allowed = {
    [settings]: ['specimen-serif', 'specimen-legible', 'note-heading'],
    [display]: ['writing-serif', 'writing-legible'],
  };
  for (const [owner, names] of Object.entries(allowed))
    for (const name of names) {
      const value = `font-${name}`;
      assert.equal(rawTypeRole(owner, value), false, `${owner}: ${value}`);
      const other = owner === settings ? display : settings;
      for (const path of [other, 'apps/web/src/screen.tsx'])
        assert.equal(rawTypeRole(path, value), true, `${path}: ${value}`);
    }
  assert.equal(rawTypeRole(settings, 'font-specimen-serif text-sm'), true);
  assert.equal(rawTypeRole('apps/web/src/screen.tsx', 'font-note'), false);
});
