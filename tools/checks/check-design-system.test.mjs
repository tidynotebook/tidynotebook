import assert from 'node:assert/strict';
import test from 'node:test';
import { scanFile } from './check-design-rules.mjs';
/** @param {string} path @param {string} source */
const inspectDesignSource = (path, source) => scanFile(path, source).spacing;
await test('features compose primitives instead of setting spacing', () => {
  const issues = inspectDesignSource(
    'apps/web/src/example.tsx',
    'const x=<div className="coarse:px-4 mt-2 space-y-2 min-h-0 p-[length:13px]" style={{padding:12}}/>;',
  );
  for (const rule of [
    'feature-spacing',
    'feature-margin',
    'child-spacing',
    'minimum-height',
    'arbitrary-value',
    'inline-spacing',
  ])
    assert.ok(
      issues.some((i) => i.rule === rule),
      rule,
    );
  assert.deepEqual(
    inspectDesignSource(
      'apps/web/src/example.tsx',
      'const x=<Stack gap={3} pad={4} className="m-0 text-body"/>;',
    ),
    [],
  );
});
await test('shared components accept only the spacing scale', () => {
  assert.deepEqual(
    inspectDesignSource(
      'packages/ui/src/example.tsx',
      'const x="p-3 gap-0.5 coarse:px-4 px-2!";',
    ),
    [],
  );
  assert.equal(
    inspectDesignSource(
      'packages/ui/src/example.tsx',
      'const x="p-5 coarse:gap-7";',
    ).filter((i) => i.rule === 'spacing-scale').length,
    2,
  );
});
await test('custom layout CSS and specificity hacks are refused', () => {
  const issues = inspectDesignSource(
    'packages/ui/src/example.css',
    '@utility row { padding: 8px; } .panel .row { gap: 4px; } .row.row {height:28px}',
  );
  for (const rule of [
    'component-css',
    'screen-selector',
    'specificity',
    'component-selector',
  ])
    assert.ok(
      issues.some((i) => i.rule === rule),
      rule,
    );
});

await test('shared components reject arbitrary properties and variants and row minimum heights', () => {
  const issues = inspectDesignSource(
    'packages/ui/src/example.tsx',
    'const x="[--surface:var(--fill)] [&_button]:w-full min-h-8";',
  );
  assert.equal(
    issues.filter((issue) => issue.rule === 'arbitrary-value').length,
    2,
  );
  assert.ok(issues.some((issue) => issue.rule === 'minimum-height'));
});

await test('state utilities set only the approved inherited theme tokens', () => {
  assert.deepEqual(
    inspectDesignSource(
      'packages/ui/src/theme.css',
      `@utility state-overlay {
        --notes-surface-hover: var(--notes-overlay-hover);
        --notes-surface-active: var(--notes-overlay-selected);
        --notes-row-hover-muted: var(--notes-overlay-hover-text-muted);
        --notes-row-hover-accent: var(--notes-overlay-hover-text-accent);
        --notes-row-hover-success: var(--notes-overlay-hover-text-success);
        --notes-row-hover-danger: var(--notes-overlay-hover-text-danger);
        --notes-row-active-muted: var(--notes-overlay-selected-text-muted);
        --notes-row-active-accent: var(--notes-overlay-selected-text-accent);
        --notes-row-active-success: var(--notes-overlay-selected-text-success);
        --notes-row-active-danger: var(--notes-overlay-selected-text-danger);
      }`,
    ),
    [],
  );
  assert.ok(
    inspectDesignSource(
      'packages/ui/src/theme.css',
      '@utility state-overlay { padding: 8px; }',
    ).some((issue) => issue.rule === 'component-css'),
  );
});

await test('content variants stay at shared markup boundaries', () => {
  assert.ok(
    inspectDesignSource(
      'apps/web/src/example.tsx',
      'const c="content-pre:p-3";',
    ).some((issue) => issue.rule === 'content-boundary'),
  );
  assert.deepEqual(
    inspectDesignSource(
      'packages/ui/src/preview-surface.tsx',
      'const c="content-pre:p-3";',
    ),
    [],
  );
});

await test('CSS role aliases are refused', () => {
  assert.deepEqual(
    inspectDesignSource(
      'packages/ui/src/example.css',
      ':root { --ui-control: 12px; }',
    ),
    [
      {
        file: 'packages/ui/src/example.css',
        rule: 'role-alias',
        match: 'ui-control',
      },
    ],
  );
});

await test('template spacing reads raw text while general rules read cooked text', () => {
  const result = scanFile(
    'apps/web/src/example.ts',
    'const x = `p\\u002d5 text\\u002dxs`;',
  );
  assert.deepEqual(result.spacing, []);
  assert.ok(result.rules.some((i) => i.rule === 'banned-class'));
  const raw = scanFile('apps/web/src/example.ts', 'const x = `p-5`;');
  assert.ok(raw.spacing.some((i) => i.rule === 'feature-spacing'));
});
await test('every scanned source keeps spacing on the scale', () => {
  const rules = (/** @type {string} */ path, /** @type {string} */ source) =>
    inspectDesignSource(path, source).map((i) => i.rule);
  assert.deepEqual(
    rules('apps/docs/src/example.ts', 'const x="gap-1.5 pl-5";'),
    ['spacing-scale', 'spacing-scale'],
  );
  assert.deepEqual(
    rules('apps/docs/src/example.ts', 'const x="gap-2 pt-20 [&_h2]:mt-10";'),
    [],
  );
  assert.deepEqual(
    rules('packages/editor/src/example.ts', 'const x="px-px";'),
    ['spacing-scale'],
  );
  assert.deepEqual(
    rules(
      'packages/editor/src/example.ts',
      "const x={padding:'1px 4px', margin:'0px', paddingBlock:'calc(var(--spacing) * 1.5)', paddingInline:'var(--spacing)'};",
    ),
    ['spacing-scale', 'spacing-scale', 'spacing-scale'],
  );
});
await test('a component has no outer margin outside rendered Markdown', () => {
  const rules = (/** @type {string} */ path, /** @type {string} */ source) =>
    inspectDesignSource(path, source).map((i) => i.rule);
  assert.deepEqual(rules('packages/ui/src/example.ts', 'const x="mt-2";'), [
    'outer-margin',
  ]);
  assert.deepEqual(rules('apps/docs/src/example.ts', 'const x="mb-6";'), [
    'outer-margin',
  ]);
  assert.deepEqual(
    rules(
      'apps/docs/src/example.ts',
      'const x="m-0 mx-auto -mx-2 [&_p]:my-4 content-pre:my-0 [&>:last-child]:mb-0!";',
    ),
    [],
  );
  assert.deepEqual(rules('apps/docs/src/example.ts', 'const x="p-5!";'), [
    'spacing-scale',
  ]);
});
await test('a gap container takes no child margin', () => {
  const issues = inspectDesignSource(
    'packages/ui/src/example.tsx',
    'const x=<div className="flex gap-2"><span className="-mx-2"/></div>;const y=<Stack gap={2}><span className="-ms-1"/></Stack>;',
  ).filter((i) => i.rule === 'gap-and-margin');
  assert.equal(issues.length, 2);
});
await test('two actions in a row form one action group', () => {
  const rules = (/** @type {string} */ source) =>
    inspectDesignSource('apps/web/src/example.tsx', source)
      .map((i) => i.rule)
      .filter((rule) => rule === 'action-group');
  assert.deepEqual(
    rules(
      'const x=<Stack><Button>A</Button><Link className={buttonClassName({})} to="/">B</Link></Stack>;',
    ),
    ['action-group'],
  );
  assert.deepEqual(
    rules(
      'const x=<Stack><ActionGroup><Button>A</Button><Button>B</Button></ActionGroup><DialogFooter><Button>A</Button><Button>B</Button></DialogFooter></Stack>;',
    ),
    [],
  );
  assert.deepEqual(
    rules(
      'const x=<AuthFrame><Form><Button type="submit">A</Button></Form><Link className={buttonClassName({})} to="/">B</Link></AuthFrame>;',
    ),
    ['action-group'],
  );
});
await test('a spacing token off the grid states its reason', async () => {
  const { spacingStandardCss } = await import('./design-spacing.mjs');
  /** @type {string[]} */
  const found = [];
  spacingStandardCss(
    'packages/ui/src/theme.css',
    [
      '@theme {',
      '  --spacing-a: 2.75rem;',
      '  --spacing-b: calc(1.5 * var(--spacing));',
      '  /* An optical offset. */',
      '  --spacing-c: 1px;',
      '  --spacing-d: calc(var(--spacing-a) - 2 * var(--spacing));',
      '  --spacing-e: 0.5625rem;',
      '}',
      '.x { padding: 6px; margin-block: 1em; gap: --spacing(5); }',
    ].join('\n'),
    (rule, match) => found.push(`${rule} ${match}`),
  );
  assert.deepEqual(found, [
    'spacing-scale padding: 6px',
    'spacing-scale gap: --spacing(5)',
    'spacing-token-reason spacing-b',
    'spacing-token-reason spacing-e',
  ]);
});
await test('an element factory cannot hide inline spacing', () => {
  assert.deepEqual(
    inspectDesignSource(
      'apps/web/src/example.ts',
      "createElement('p', { style: { color: tone, padding: 12 } });",
    ).map(({ rule }) => rule),
    ['inline-spacing'],
  );
});
