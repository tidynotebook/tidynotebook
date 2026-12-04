import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import test from 'node:test';
import { root } from './workspace.mjs';
import { productName, productShortName } from '../packages/core/src/product.ts';
import { productName as docsProductName } from '../apps/docs/src/site.ts';

const whitespace = String.raw`\s|&(?:nbsp|NonBreakingSpace|thinsp|ensp|emsp);|&#(?:0*32|0*160|x0*(?:20|a0));|\\(?:[nrt]|x(?:20|a0)|u(?:0020|00a0))`;
const markup = String.raw`</?[A-Za-z][\w.:-]*(?:\s+[^<>]*?)?\s*/?>|</?>|\{\s*["'\x60](?:${whitespace})+["'\x60]\s*\}|["'\x60]\s*\+\s*["'\x60]`;
const writtenName = new RegExp(
  `(tidy)(?:${whitespace}|${markup})+(notebook)\\b`,
  'gi',
);
const formerNames = /Notes ?[Aa]pp\b|Tidy[Nn]otebook\b/g;

const compatibility = new Map([
  ['apps/server/src/app.ts', ['Bearer realm="tidy notebook"']],
  ['apps/server/src/auth/mail.ts', ['^tidy notebook (?=<)']],
  [
    'apps/server/src/auth/mail.test.ts',
    ['tidy notebook <no-reply@example.com>'],
  ],
  ['apps/server/src/mcp/protocol.ts', ["name: 'tidy notebook'"]],
  ['apps/server/src/mcp/protocol.test.ts', ["name: 'tidy notebook'"]],
  [
    'packages/core/src/workspaces/welcome-note.ts',
    ['Welcome to tidy notebook.md'],
  ],
  [
    'packages/storage-server/migrations/0040_kind_eternals.sql',
    ['Welcome to tidy notebook.md'],
  ],
  ['tests/integration/api-keys.test.ts', ['Bearer realm="tidy notebook"']],
  [
    'tests/integration/welcome-note-migration.test.ts',
    ['Welcome to tidy notebook.md'],
  ],
]);

/** @param {string} source */
function* misspellings(source) {
  for (const match of source.matchAll(writtenName)) {
    if (`${match[1]} ${match[2]}` !== productName) yield match[0];
  }
  for (const match of source.matchAll(formerNames)) yield match[0];
}

await test('the written name capitalizes both words', () => {
  assert.equal(productName, 'Tidy Notebook');
  assert.equal(productShortName, 'Tidy');
  assert.equal(docsProductName, productName);
});

await test('the name check reads across line breaks, entities and split markup', () => {
  const forms = [
    'tidy\nnotebook',
    'tidy&Nbsp;Notebook',
    'Tidy&#xA0;notebook',
    'Tidy\\u00a0notebook',
    "<span>tidy</span>{' '}<span>notebook</span>",
    '"tidy " +\n "notebook"',
  ];
  for (const form of forms)
    assert.equal([...misspellings(form)].length, 1, form);
  assert.deepEqual(
    [...misspellings("<span>Tidy</span>{' '}<span>Notebook</span>")],
    [],
  );
});

await test('written surfaces use the product name', async () => {
  const listed = spawnSync(
    'git',
    ['ls-files', '--cached', '--others', '--exclude-standard', '-z'],
    { cwd: root, encoding: 'utf8' },
  );
  assert.equal(listed.status, 0, listed.stderr);
  const files = listed.stdout
    .split('\0')
    .filter(
      (file) =>
        file !== '' &&
        file !== 'CHANGELOG.md' &&
        file !== 'tools/product-name.test.mjs',
    );
  assert.ok(files.length > 0, 'git lists no file');
  /** @type {string[]} */
  const found = [];
  for (const file of files) {
    let source = await readFile(resolve(root, file), 'utf8').catch(() => '');
    if (source.includes('\0')) continue;
    for (const fixed of compatibility.get(file) ?? [])
      source = source.replaceAll(fixed, '');
    for (const spelling of misspellings(source))
      found.push(`${file}: ${JSON.stringify(spelling)}`);
  }
  assert.deepEqual(found, []);
});
