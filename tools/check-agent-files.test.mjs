import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import {
  mkdirSync,
  mkdtempSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import {
  agentPathReason,
  agentTextLine,
  allowedMarkdownPath,
  reviewerPromptLine,
  rootLineLimit,
  rootProblems,
} from './check-agent-files.mjs';

const checker = fileURLToPath(
  new URL('./check-agent-files.mjs', import.meta.url),
);

/**
 * Builds a git work tree with the given files and links, and runs the checker
 * over it.
 *
 * @param {Record<string, string>} files
 * @param {Record<string, string>} [links] Link path to link target.
 * @returns {{ status: number; output: string }}
 */
function check(files, links = {}) {
  const directory = mkdtempSync(join(tmpdir(), 'notesapp-agent-files-'));
  try {
    spawnSync('git', ['init', '-q'], { cwd: directory });
    for (const [name, content] of Object.entries(files)) {
      const file = join(directory, name);
      mkdirSync(dirname(file), { recursive: true });
      writeFileSync(file, content);
    }
    for (const [name, target] of Object.entries(links)) {
      const file = join(directory, name);
      mkdirSync(dirname(file), { recursive: true });
      symlinkSync(target, file);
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

await test('the files that agent tools read by name are refused', () => {
  for (const path of [
    'CLAUDE.md',
    'apps/web/CLAUDE.md',
    'claude.local.md',
    'GEMINI.md',
    'packages/core/AGENTS.md',
    'AGENTS.override.md',
    '.claude/settings.json',
    '.claude/skills/review/SKILL.md',
    '.agents/skills/review/SKILL.md',
    '.cursor/rules/style.mdc',
    '.cursorrules',
    '.windsurfrules',
    '.codex/config.toml',
    '.github/copilot-instructions.md',
    '.github/instructions/web.instructions.md',
    '.github/prompts/release.prompt.md',
    'tools/review.prompt.md',
  ])
    assert.notEqual(agentPathReason(path), null, path);
});

await test('the root AGENTS.md and ordinary files pass the path rule', () => {
  for (const path of [
    'AGENTS.md',
    'README.md',
    'docs/guide/mcp.md',
    'apps/server/src/mcp/agent-tokens.ts',
    '.github/workflows/ci.yml',
    '.coderabbit.yaml',
  ])
    assert.equal(agentPathReason(path), null, path);
});

await test('Markdown for people and shipped skills are allowed', () => {
  for (const path of [
    'AGENTS.md',
    'README.md',
    'CONTRIBUTING.md',
    'CHANGELOG.md',
    'tests/browser/README.md',
    'docs/decisions/0001-a.md',
    '.github/PULL_REQUEST_TEMPLATE.md',
    '.github/ISSUE_TEMPLATE/bug_report.md',
    'integrations/tidy-notebook/skills/tidy-notebook/SKILL.md',
  ])
    assert.ok(allowedMarkdownPath(path), path);
  for (const path of ['progress.md', 'tools/NOTES.md', 'apps/web/rules.md'])
    assert.ok(!allowedMarkdownPath(path), path);
});

await test('text that speaks to an agent is found', () => {
  assert.equal(agentTextLine('# Notes\n\nAgents must run the tests.\n'), 3);
  assert.equal(agentTextLine('Claude, read this first.'), 1);
  assert.equal(agentTextLine('You must not merge.'), 1);
  assert.equal(agentTextLine('The user agent header is logged.'), null);
  assert.equal(agentTextLine('Run agent-browser for the screenshot.'), null);
  assert.equal(agentTextLine('A plain list of steps.'), null);
});

await test('the root AGENTS.md stays short and links nowhere', () => {
  assert.deepEqual(
    rootProblems('# Tidy Notebook\n\nOnly the owner merges.\n'),
    [],
  );
  assert.equal(rootProblems('Read [the rules](docs/rules.md).\n').length, 1);
  assert.equal(rootProblems('See docs/agents/review.md.\n').length, 1);
  assert.equal(rootProblems('line\n'.repeat(rootLineLimit + 1)).length, 1);
});

await test('a CodeRabbit configuration holds no prose instructions', () => {
  assert.equal(reviewerPromptLine('reviews:\n  profile: chill\n'), null);
  assert.equal(
    reviewerPromptLine('reviews:\n  path_instructions:\n    - path: "**"\n'),
    2,
  );
  assert.equal(
    reviewerPromptLine('    - path: "**"\n      instructions: Be strict.\n'),
    2,
  );
});

await test('a clean tree passes', () => {
  const result = check({
    'AGENTS.md': '# Project\n\nOnly the owner merges.\n',
    'README.md': 'Connect Claude or another agent.\n',
    'docs/guide/mcp.md': 'Connect an AI agent.\n',
    'tools/notes.md': 'A list of build steps.\n',
  });
  assert.equal(result.status, 0, result.output);
});

await test('an agent file fails and the message says where the text goes', () => {
  const result = check({
    'AGENTS.md': '# Project\n',
    'apps/web/CLAUDE.md': 'Use the design tokens.\n',
  });
  assert.equal(result.status, 1);
  assert.match(result.output, /apps\/web\/CLAUDE\.md/);
  assert.match(result.output, /oxlint rule or a tools\/check-\*\.mjs script/);
  assert.match(result.output, /docs\//);
  assert.match(result.output, /root AGENTS\.md/);
});

await test('Markdown outside the docs that speaks to an agent fails', () => {
  const result = check({
    'tools/review-checklist.md': '# Review\n\nThe agent must run lint.\n',
  });
  assert.equal(result.status, 1);
  assert.match(result.output, /tools\/review-checklist\.md:3/);
});

await test('a link to an agent folder fails', () => {
  const result = check(
    { 'skills/review/SKILL.md': '# Review\n' },
    { '.claude/skills': '../skills' },
  );
  assert.equal(result.status, 1);
  assert.match(result.output, /\.claude\/skills/);
});

await test('an unknown argument prints the usage', () => {
  const result = spawnSync(process.execPath, [checker, '--fix'], {
    encoding: 'utf8',
  });
  assert.equal(result.status, 1);
  assert.match(result.stderr, /Usage: node tools\/check-agent-files\.mjs/);
});
