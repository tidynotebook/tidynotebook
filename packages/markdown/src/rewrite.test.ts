import assert from 'node:assert/strict';
import test from 'node:test';
import { extractLinks } from './links.ts';
import { classifyUrl } from './policy.ts';
import {
  mapRelativeReferences,
  migrateLegacyReferences,
  portableRelativePath,
  rewriteRelativeReferences,
} from './rewrite.ts';

await test('a portable path reaches every note name that a path may hold', () => {
  // A name with `#` or `?` gave a destination that ended at the fragment or
  // the query, so the link reached no note.
  for (const target of [
    'C# notes.md',
    'What? Why.md',
    'plan (draft) 100%.md',
    'a <b> c.md',
    'deep/folder/caf\u00e9 & tea.md',
    'R&amp;D.md',
    // A colon made the path an address with a scheme.
    'Meeting: Q3.md',
    'https:evil.com.md',
    'mailto:me.md',
  ]) {
    const destination = portableRelativePath('notes/source.md', target);
    const resolved = classifyUrl(destination, 'notes/source.md');
    assert.equal(resolved.kind, 'relative', destination);
    assert.equal(
      resolved.kind === 'relative' ? resolved.path : '',
      target,
      destination,
    );
    const links = extractLinks(`[x](${destination})`, 'notes/source.md');
    assert.deepEqual(
      links.map((link) => link.targetPath),
      [target],
      destination,
    );
  }
  assert.equal(
    portableRelativePath('a/b.md', 'a/C# 50%.md'),
    'C%23%2050%25.md',
  );
});

await test('a rename to a name with a colon keeps a link to the note', () => {
  const rewritten = rewriteRelativeReferences(
    '[A](a.md)',
    'notes/b.md',
    new Map([['notes/a.md', 'https:evil.com.md']]),
  );
  assert.equal(rewritten.text, '[A](../https%3Aevil.com.md)');
  const target = classifyUrl('../https%3Aevil.com.md', 'notes/b.md');
  assert.equal(target.kind, 'relative');
  assert.equal(
    target.kind === 'relative' ? target.path : '',
    'https:evil.com.md',
  );
});

await test('a move rewrites inbound links and links inside the moved note', () => {
  const moved = new Map([
    ['folder/a.md', 'archive/a.md'],
    ['folder/b.md', 'folder/deep/b.md'],
  ]);
  const rewritten = rewriteRelativeReferences(
    '[A](a.md) and ![map](../attachments/map.png)',
    'folder/b.md',
    moved,
  );
  assert.equal(
    rewritten.text,
    '[A](../../archive/a.md) and ![map](../../attachments/map.png)',
  );
  assert.equal(rewritten.count, 2);
});

await test('a version that goes to its own path does not follow the note that leaves it', () => {
  const moved = new Map([['Plan.md', 'Archive/Other.md']]);
  const source = '[X](X.md) and [the other](Plan.md)';
  assert.equal(
    rewriteRelativeReferences(source, 'Plan.md', moved, 'Plan.md').text,
    '[X](X.md) and [the other](Archive/Other.md)',
  );
});

await test('legacy references migrate and dead references are reported', () => {
  const migrated = migrateLegacyReferences(
    '[A](/notes/3f2504e0-4f89-41d3-9a0c-0305e82c3301) ![x](/attachments/0a1b2c3d-4e5f-4a6b-8c9d-0e1f2a3b4c5d) [dead](/notes/7c9e6679-7425-40de-944b-e07fc1f90ae7)',
    'folder/current.md',
    {
      notes: new Map([['3f2504e0-4f89-41d3-9a0c-0305e82c3301', 'plan.md']]),
      attachments: new Map([
        ['0a1b2c3d-4e5f-4a6b-8c9d-0e1f2a3b4c5d', 'attachments/image.png'],
      ]),
    },
  );
  assert.equal(
    migrated.text,
    '[A](../plan.md) ![x](../attachments/image.png) [dead](/notes/7c9e6679-7425-40de-944b-e07fc1f90ae7)',
  );
  assert.deepEqual(migrated.deadReferences, [
    '/notes/7c9e6679-7425-40de-944b-e07fc1f90ae7',
  ]);
});

await test('a map rewrites each relative destination and keeps the rest', () => {
  const seen: string[] = [];
  const mapped = mapRelativeReferences(
    [
      '[Start](start.md#first-note) and [Rules](../../SECURITY.md)',
      '[Site](https://example.com/a.md), [Here](#top) and [Kept](kept.md)',
      '',
      '[ref]: other.md',
    ].join('\n'),
    'docs/guide/README.md',
    (path, fragment) => {
      seen.push(`${path}${fragment}`);
      return path.endsWith('kept.md') ? null : `/site/${path}${fragment}`;
    },
  );
  assert.deepEqual(seen, [
    'docs/guide/start.md#first-note',
    'SECURITY.md',
    'docs/guide/kept.md',
    'docs/guide/other.md',
  ]);
  assert.equal(
    mapped.text,
    [
      '[Start](/site/docs/guide/start.md#first-note) and [Rules](/site/SECURITY.md)',
      '[Site](https://example.com/a.md), [Here](#top) and [Kept](kept.md)',
      '',
      '[ref]: /site/docs/guide/other.md',
    ].join('\n'),
  );
  assert.equal(mapped.count, 3);
});

await test('a rewrite only changes destinations when they repeat in labels and titles', () => {
  const source = [
    '\ufeff[../Reference.md](../Reference.md "../Reference.md")',
    '![map.png](<map.png> "map.png")',
    '',
    '[folder&amp;name.md]: folder&amp;name.md',
  ].join('\r\n');
  const mapped = rewriteRelativeReferences(
    source,
    'Templates/Seed.md',
    new Map([['Templates/Seed.md', 'Projects/Weekly/New.md']]),
  );
  assert.equal(
    mapped.text,
    [
      '\ufeff[../Reference.md](../../Reference.md "../Reference.md")',
      '![map.png](<../../Templates/map.png> "map.png")',
      '',
      '[folder&amp;name.md]: ../../Templates/folder%26name.md',
    ].join('\r\n'),
  );
  assert.equal(mapped.count, 3);
});

await test('a move and a legacy migration keep the target and its fragment', () => {
  const target = 'notes/R&amp;D.md';
  const before = 'notes/old.md';
  const after = 'deep/notes/new.md';
  const moved = rewriteRelativeReferences(
    '[x](R&amp;amp;D.md#guide)',
    before,
    new Map([[before, after]]),
  );
  assert.equal(moved.text, '[x](../../notes/R%26amp;D.md#guide)');
  assert.equal(extractLinks(moved.text, after)[0]?.targetPath, target);

  const id = '3f2504e0-4f89-41d3-9a0c-0305e82c3301';
  const migrated = migrateLegacyReferences(`[x](/notes/${id}#guide)`, before, {
    notes: new Map([[id, target]]),
    attachments: new Map(),
  });
  assert.equal(migrated.text, '[x](R%26amp;D.md#guide)');
  assert.equal(extractLinks(migrated.text, before)[0]?.targetPath, target);
});

await test('a rewrite leaves fragments outside the allowed syntax intact', () => {
  const id = '3f2504e0-4f89-41d3-9a0c-0305e82c3301';
  const fragment = String.raw`#part\)end`;
  const relative = `[x](a.md${fragment})`;
  assert.deepEqual(
    rewriteRelativeReferences(
      relative,
      'notes/old.md',
      new Map([['notes/old.md', 'notes/new.md']]),
    ),
    { text: relative, count: 0 },
  );
  const legacy = `[x](/notes/${id}${fragment})`;
  assert.deepEqual(
    migrateLegacyReferences(legacy, 'notes/old.md', {
      notes: new Map([[id, 'notes/a.md']]),
      attachments: new Map(),
    }),
    { text: legacy, count: 0, deadReferences: [] },
  );
});
