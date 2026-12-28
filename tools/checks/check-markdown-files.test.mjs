import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import {
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { allowedMarkdown, isMarkdown } from './check-markdown-files.mjs';

/** @param {string} path */
const allowedMarkdownPath = (path) =>
  allowedMarkdown.some((pattern) => pattern.test(path));

const checker = fileURLToPath(
  new URL('./check-markdown-files.mjs', import.meta.url),
);

/**
 * Builds a git work tree with the given files and runs the checker over it.
 *
 * @param {Record<string, string>} files
 * @param {string} [ignore] The text of `.gitignore`.
 * @returns {{ status: number; output: string }}
 */
function check(files, ignore = '') {
  const directory = mkdtempSync(join(tmpdir(), 'tidynotebook-markdown-files-'));
  try {
    spawnSync('git', ['init', '-q'], { cwd: directory });
    writeFileSync(join(directory, '.gitignore'), ignore);
    for (const [name, content] of Object.entries(files)) {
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

await test('the product and platform Markdown is on the allowlist', () => {
  for (const path of [
    'README.md',
    'AGENTS.md',
    'CHANGELOG.md',
    'CODE_OF_CONDUCT.md',
    'CONTRIBUTING.md',
    'DESIGN.md',
    'SECURITY.md',
    'LICENSE.md',
    'tools/release/third-party/rust-runtime/upstream/vex-sdk/LICENSE.md',
    'packages/ui/THIRD_PARTY_LICENSES.md',
    'docs/guide/README.md',
    'docs/guide/self-hosting.md',
    'docs/guide/nested/page.mdx',
    'integrations/README.md',
    'integrations/tidy-notebook/skills/tidy-notebook/SKILL.md',
    '.github/ISSUE_TEMPLATE/bug_report.md',
    '.github/PULL_REQUEST_TEMPLATE.md',
  ])
    assert.equal(allowedMarkdownPath(path), true, path);
});

await test('internal Markdown is not on the allowlist', () => {
  for (const path of [
    'docs/DESIGN.md',
    'docs/README.md',
    'docs/decisions/0001-a-choice.md',
    'docs/design/001-a-design/README.md',
    'docs/development/process.md',
    'docs/runbook/deploy.md',
    'docs/guide.md',
    'packages/ui/DESIGN.md',
    'packages/ui/README.md',
    'packages/core/AGENTS.md',
    'apps/web/CLAUDE.md',
    'CLAUDE.md',
    'tools/README.md',
    '.claude/skills/review/SKILL.md',
    '.github/copilot-instructions.md',
    '.github/ISSUE_TEMPLATE/nested/bug.md',
    'notes.mdx',
  ])
    assert.equal(allowedMarkdownPath(path), false, path);
});

await test('only .md and .mdx files are Markdown, in any case', () => {
  assert.equal(isMarkdown('docs/NOTES.MD'), true);
  assert.equal(isMarkdown('docs/page.mdx'), true);
  assert.equal(isMarkdown('docs/assets/demo.gif'), false);
  assert.equal(isMarkdown('docs/design/mockup.html'), false);
  assert.equal(isMarkdown('tools/readme.txt'), false);
});

await test('a tree with only allowed Markdown passes', () => {
  const result = check({
    'AGENTS.md': '# Project\n',
    'README.md': '# Project\n',
    'docs/guide/README.md': '# Guide\n',
    'docs/assets/demo.gif': 'GIF89a',
  });
  assert.equal(result.status, 0, result.output);
  assert.match(result.output, /Markdown files: 3 on the allowlist\./);
});

await test('internal Markdown fails and each file is named', () => {
  const result = check({
    'README.md': '# Project\n',
    'docs/runbook/deploy.md': '# Deploy\n',
    'packages/ui/README.md': '# UI\n',
    'docs/NOTES.MD': '# Notes\n',
  });
  assert.equal(result.status, 1);
  assert.match(result.output, /docs\/runbook\/deploy\.md: not on the/);
  assert.match(result.output, /packages\/ui\/README\.md: not on the/);
  assert.match(result.output, /docs\/NOTES\.MD: not on the/);
  assert.doesNotMatch(result.output, /^ {2}README\.md/m);
});

await test('ignored files are not checked', () => {
  const result = check(
    { 'README.md': '# Project\n', 'scratch/notes.md': '# Notes\n' },
    'scratch/\n',
  );
  assert.equal(result.status, 0, result.output);
});

await test('the Markdown of a local worktree is not checked', () => {
  const ignore = readFileSync(
    new URL('../../.gitignore', import.meta.url),
    'utf8',
  );
  const result = check(
    {
      'README.md': '# Project\n',
      '.worktrees/task/docs/runbook/deploy.md': '# Deploy\n',
    },
    ignore,
  );
  assert.equal(result.status, 0, result.output);
});

await test('an unknown argument prints the usage', () => {
  const result = spawnSync(process.execPath, [checker, '--fix'], {
    encoding: 'utf8',
  });
  assert.equal(result.status, 1);
  assert.match(
    result.stderr,
    /Usage: node tools\/checks\/check-markdown-files\.mjs/,
  );
});
