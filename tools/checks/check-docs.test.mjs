import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import {
  namedPaths,
  relativeLinks,
  retiredNames,
  styleProblems,
} from './check-docs.mjs';

// The fixtures below are disposable trees under the system temporary
// directory. They are never committed as application code.
const checker = fileURLToPath(new URL('./check-docs.mjs', import.meta.url));

/** A complete tree that satisfies every rule. */
const baseline = {
  'README.md': '# Project\n\nSee [the guide](docs/guide/README.md).\n',
  'CONTRIBUTING.md':
    '# Contributing\n\nRead [the guide](docs/guide/README.md).\n',
  'DESIGN.md': '# Design rules\n',
  'docs/guide/README.md': '# Guide\n\nWrite and keep notes.\n',
  'docs/guide/quickstart.md':
    '# Quick start\n\nRun a server.\n\n' + '```sh\ndocker compose up -d\n```\n',
};

/**
 * Runs the checker over the baseline tree with the given changes. A value of
 * the empty string removes the file.
 *
 * @param {Record<string, string>} overrides
 * @returns {{ status: number; output: string }}
 */
function check(overrides) {
  const directory = mkdtempSync(join(tmpdir(), 'tidynotebook-docs-'));
  try {
    for (const [name, content] of Object.entries({
      ...baseline,
      ...overrides,
    })) {
      if (content === '') continue;
      const file = join(directory, name);
      mkdirSync(dirname(file), { recursive: true });
      writeFileSync(file, content);
    }
    const result = spawnSync(process.execPath, [checker, '--root', directory], {
      encoding: 'utf8',
    });
    return {
      status: result.status ?? 1,
      output: `${result.stdout ?? ''}${result.stderr ?? ''}`,
    };
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
}

await test('a complete tree passes', () => {
  const result = check({});
  assert.equal(result.status, 0, result.output);
  assert.match(
    result.output,
    /Markdown files under docs\/ passed integrity checks/,
  );
});

await test('guide and root text reject en and em dash characters', () => {
  const result = check({
    'AGENTS.md': '# Instructions\n\nKeep the notes\u2014read them.\n',
    'SECURITY.md': '# Security\n\nUse steps 1\u20134.\n',
    '.github/ISSUE_TEMPLATE/bug.md': 'A\u2013B\n',
    'docs/guide/quickstart.md': '# Guide\n\nOpen the app\u2014then sign in.\n',
  });
  assert.equal(result.status, 1, result.output);
  for (const name of [
    'AGENTS.md:3',
    'SECURITY.md:3',
    '.github/ISSUE_TEMPLATE/bug.md:1',
    'docs/guide/quickstart.md:3',
  ])
    assert.ok(result.output.includes(`${name}: Use a hyphen`), result.output);
});

await test('the link reader skips absolute links, anchors and code', () => {
  assert.deepEqual(
    relativeLinks(
      '[a](./one.md) [b](https://example.com/x) [c](#here) [d](../two.md#part)\n' +
        '`[e](./three.md)`\n\n```text\n[f](./four.md)\n```\n',
    ),
    ['./one.md', '../two.md'],
  );
});

await test('a relative link to a missing file fails', () => {
  const result = check({
    'docs/guide/quickstart.md':
      '# Quick start\n\nSee [the gone page](./gone.md).\n',
  });
  assert.equal(result.status, 1);
  assert.match(result.output, /"\.\/gone\.md" resolves to no file/);
});

await test('a broken link in a root file fails', () => {
  const result = check({
    'README.md': '# Project\n\nSee [the documents](docs/gone.md).\n',
  });
  assert.equal(result.status, 1);
  assert.match(result.output, /README\.md: the link "docs\/gone\.md"/);
});

await test('a missing root file fails', () => {
  const result = check({ 'CONTRIBUTING.md': '' });
  assert.equal(result.status, 1);
  assert.match(result.output, /CONTRIBUTING\.md: missing/);
});

await test('the path reader finds a repository path inside a code span', () => {
  const found = namedPaths(
    '# A page\n\nRead `apps/web/src/app.tsx` and `packages/core/`.\n' +
      'It is not `a phrase` and not `./relative.ts`.\n',
  );
  assert.deepEqual(
    found.map((entry) => entry.path),
    ['apps/web/src/app.tsx', 'packages/core/'],
  );
  assert.equal(found[0]?.line, 3);
});

await test('the path reader passes over a shape with a placeholder in it', () => {
  const found = namedPaths('`apps/web/src/features/<feature>/<name>.tsx`\n');
  assert.deepEqual(found, []);
});

await test('a guide page that names a file which is gone fails', () => {
  // The defect this covers: a page pointed at two files under a server
  // directory that a change moved, and nothing refused the pointer, so the
  // page told a reader to open a file that is not there.
  const result = check({
    'docs/guide/self-hosting.md':
      '# Self-hosting\n\nRead `apps/server/src/http/register.ts`.\n',
  });
  assert.equal(result.status, 1);
  assert.match(
    result.output,
    /"apps\/server\/src\/http\/register\.ts" names no file/,
  );
});

await test('a guide page that names the move to Trash Delete fails', () => {
  // Issue 245: the guide said Delete note and Delete folder for the action
  // that the application calls Move to Trash.
  const result = check({
    'docs/guide/quickstart.md':
      '# Quick start\n\nRemove a folder.\n\n' +
      'Open the row menu and select **Delete folder**.\n',
  });
  assert.equal(result.status, 1);
  assert.match(
    result.output,
    /quickstart\.md:5: \*\*Delete folder\*\* names an action the application calls Move to Trash/,
  );
});

await test('the retired names are found and the application words pass', () => {
  assert.deepEqual(
    retiredNames('Select **Delete note**.\nSelect **Delete this note**.'),
    [
      { line: 1, name: '**Delete note**' },
      { line: 2, name: '**Delete this note**' },
    ],
  );
  assert.deepEqual(
    retiredNames('Select **Move to Trash**. In Trash, **Delete** removes it.'),
    [],
  );
});

// These shapes have no placement or prose policy. Each still gets link checks.
await test('optional layouts and measured prose keep link integrity', () => {
  for (const path of [
    'docs/guide/reference.md',
    'docs/guide/Deep Folder/inner/reference.md',
  ]) {
    const text = 'Ordinary record\n===\n\nIt took 300 ms for 10 KB at 40%.\n';
    const accepted = check({ [path]: text });
    assert.equal(accepted.status, 0, `${path}: ${accepted.output}`);
    const broken = check({ [path]: text + '[gone](gone.md)\n' });
    assert.equal(broken.status, 1, path);
    assert.match(broken.output, /the link "gone\.md" resolves to no file/);
  }
});

await test('fence languages and historical status do not restrict examples', () => {
  for (const language of [
    '',
    'json',
    'text',
    'console',
    'ts',
    'sh',
    'bash',
    'shell',
  ]) {
    for (const status of ['active', 'superseded by an earlier record']) {
      const text =
        `# Example\n\nStatus: ${status}\n\n` +
        `\`\`\`${language}\n[literal](missing-in-example.md)\n\`\`\`\n` +
        '~~~text\n[also literal](missing-in-tilde.md)\n~~~\n' +
        '`[inline](missing-inline.md)`\n';
      const path = 'docs/guide/reference.md';
      const accepted = check({ [path]: text });
      assert.equal(accepted.status, 0, accepted.output);
      const broken = check({ [path]: text + '[gone](gone.md)\n' });
      assert.equal(broken.status, 1);
      assert.match(broken.output, /the link "gone\.md" resolves to no file/);
      assert.doesNotMatch(broken.output, /missing-in-|missing-inline/);
    }
  }
});

await test('a long guide page still checks paths and links', () => {
  const path = 'docs/guide/reference.md';
  const text = '# Architecture\n\n' + 'Text.\n'.repeat(200);
  const accepted = check({ [path]: text });
  assert.equal(accepted.status, 0, accepted.output);
  const broken = check({ [path]: text + '[gone](gone.md)\n`apps/gone.ts`\n' });
  assert.equal(broken.status, 1);
  assert.match(broken.output, /the link "gone\.md" resolves to no file/);
  assert.match(broken.output, /the path "apps\/gone\.ts" names no file/);
});

await test('nested guide pages keep current paths and safe action names', () => {
  const path = 'docs/guide/nested/page.md';
  const accepted = check({
    [path]: '# Page\n\nRead `apps/present.ts` and `apps/<name>.ts`.\n',
    'apps/present.ts': 'export {};\n',
  });
  assert.equal(accepted.status, 0, accepted.output);
  const broken = check({ [path]: '# Page\n\nRead `apps/gone.ts`.\n' });
  assert.equal(broken.status, 1);
  assert.match(broken.output, /the path "apps\/gone\.ts" names no file/);
  const unsafe = check({
    'docs/guide/nested/page.md': '# Page\n\nSelect **Delete note**.\n',
  });
  assert.equal(unsafe.status, 1);
  assert.match(
    unsafe.output,
    /names an action the application calls Move to Trash/,
  );
  const safe = check({
    'docs/guide/quickstart.md':
      '# Page\n\nSelect **Move to Trash**. In Trash, **Delete** removes it.\n',
  });
  assert.equal(safe.status, 0, safe.output);
});

await test('the required root files must exist and keep valid links', () => {
  for (const path of ['README.md', 'CONTRIBUTING.md', 'DESIGN.md']) {
    const missing = check({ [path]: '' });
    assert.equal(missing.status, 1);
    assert.ok(missing.output.includes(`${path}: missing.`));
    const broken = check({ [path]: '# Root\n\n[gone](gone.md)\n' });
    assert.equal(broken.status, 1);
    assert.ok(broken.output.includes(`${path}: the link "gone.md"`));
  }
});

await test('missing and empty docs trees fail', () => {
  const directory = mkdtempSync(join(tmpdir(), 'tidynotebook-docs-empty-'));
  try {
    for (const path of ['README.md', 'CONTRIBUTING.md', 'DESIGN.md'])
      writeFileSync(join(directory, path), '# Root\n');
    for (const empty of [false, true]) {
      if (empty) mkdirSync(join(directory, 'docs'));
      const result = spawnSync(
        process.execPath,
        [checker, '--root', directory],
        { encoding: 'utf8' },
      );
      assert.equal(result.status, 1);
      assert.match(result.stderr, /docs\/: no document/);
    }
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
});

await test('bad CLI arguments fail', () => {
  for (const args of [['--unknown'], ['--root'], ['--root', '.', 'extra']]) {
    const result = spawnSync(process.execPath, [checker, ...args], {
      encoding: 'utf8',
    });
    assert.equal(result.status, 1);
    assert.match(result.stderr, /Usage: node tools\/checks\/check-docs\.mjs/);
  }
});

await test('a guide page starts with its task and names the product', () => {
  const text = [
    '# Tasks',
    '',
    'This page is for the person who plans work.',
    '',
    'Clone it into notesapp, then set `TIDYNOTEBOOK_ORIGIN`.',
    '',
    '```sh',
    'docker exec tidynotebook-postgres-1 psql',
    '```',
  ].join('\n');
  assert.deepEqual(
    styleProblems(text).map((problem) => problem.line),
    [3, 5],
  );
  assert.deepEqual(
    styleProblems('Set `TIDYNOTEBOOK_ORIGIN` and `notesapp_app`.'),
    [],
  );
  const result = check({
    'docs/guide/quickstart.md':
      '# Quick start\n\nThis page is for the operator.\n',
  });
  assert.equal(result.status, 1);
  assert.match(result.output, /quickstart\.md:3: Start with the task/);
});
