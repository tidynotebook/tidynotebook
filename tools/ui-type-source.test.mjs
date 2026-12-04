import assert from 'node:assert/strict';
import test from 'node:test';
import { rawTypeRole } from './check-design-rules.mjs';
import { uiTypeRoles } from './ui-type-roles.ts';

await test('the shared UI type roles keep their size, line height and weight', () => {
  assert.deepEqual(uiTypeRoles, {
    'title-page': { size: 20, line: 28, weight: 600 },
    'title-header': { size: 16, line: 24, weight: 600 },
    body: { size: 14, line: 20, weight: 400 },
    label: { size: 14, line: 20, weight: 500 },
    secondary: { size: 13, line: 20, weight: 400 },
    group: { size: 12, line: 16, weight: 600 },
    'key-cap': { size: 11, line: 16, weight: 400 },
    avatar: { size: 11, line: 16, weight: 600 },
  });
  const sizes = new Set(Object.values(uiTypeRoles).map(({ size }) => size));
  assert.ok(sizes.size <= 6);
  for (const [role, { line }] of Object.entries(uiTypeRoles))
    assert.equal(line % 4, 0, role);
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
    assert.equal(rawTypeRole('apps/web/src/tailwind.css', value), false);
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
