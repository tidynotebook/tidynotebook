/**
 * Agent instruction file check.
 *
 * The owner decided that the repository holds no document that only an agent
 * reads or writes. A rule that a tool can enforce is a lint rule or a check
 * script, text for people is in the docs, and the few guidelines that no tool
 * can express are in the root `AGENTS.md`. This check refuses the files that
 * agent tools read by name, and Markdown outside the allowed locations whose
 * text speaks to an agent.
 *
 * Symbolic links count, because a link such as `.claude/skills` is enough for
 * a tool to read the target. A separate root permits a disposable negative
 * check without the real tree, in the same shape as `tools/check-docs.mjs`.
 */
import { spawnSync } from 'node:child_process';
import { lstatSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { basename, join, resolve } from 'node:path';
import { root } from './workspace.mjs';

const lintRule =
  'Make an enforceable rule an oxlint rule or a tools/check-*.mjs script, put text for people in docs/, README.md or CONTRIBUTING.md, and keep a guideline that no tool can express as one line in the root AGENTS.md.';

/** Directories that an agent tool reads its instructions or skills from. */
const agentDirectories = [
  '.agents',
  '.aider',
  '.claude',
  '.cline',
  '.clinerules',
  '.codex',
  '.continue',
  '.cursor',
  '.gemini',
  '.roo',
  '.windsurf',
];

/** File names that an agent tool reads as instructions, in lower case. */
const agentFileNames = new Set([
  'agents.md',
  'agents.override.md',
  'claude.md',
  'claude.local.md',
  'gemini.md',
  '.cursorrules',
  '.windsurfrules',
  '.clinerules',
  '.roorules',
  '.aider.conf.yml',
  'copilot-instructions.md',
]);

/** Paths under `.github` that GitHub Copilot reads as prompts. */
const copilotPrefixes = [
  '.github/instructions/',
  '.github/prompts/',
  '.github/chatmodes/',
  '.github/agents/',
];

/**
 * Markdown that may speak about agents, because people read it or the
 * product ships it to the users.
 */
const allowedMarkdown = [
  /^AGENTS\.md$/,
  /^(?:CHANGELOG|CODE_OF_CONDUCT|CONTRIBUTING|SECURITY)\.md$/,
  /(?:^|\/)README\.md$/,
  /(?:^|\/)LICENSE(?:\.[^/]*)?\.md$/,
  /(?:^|\/)THIRD_PARTY_LICENSES\.md$/,
  /^docs\//,
  /^\.github\/ISSUE_TEMPLATE\/[^/]+\.md$/,
  /^\.github\/PULL_REQUEST_TEMPLATE\.md$/,
  /^integrations\/[^/]+\/skills\/[^/]+\/SKILL\.md$/,
  /^tools\/third-party\//,
];

/** Words that mark text written to an agent. */
const agentWords =
  /\b(?:ai agents?|coding agents?|agents?|claude|codex|copilot|gemini|cursor rules|windsurf|llms?|the assistant|you must)\b/i;

/** Words that name something else and hold an agent word. */
const otherWords = /\b(?:user[ -]agents?|agent-browser)\b/gi;

/** The most lines that the root `AGENTS.md` may hold. */
export const rootLineLimit = 20;

/**
 * Why a path is an agent instruction file, or `null` when it is not one.
 *
 * @param {string} path A path relative to the repository root.
 * @returns {string | null}
 */
export function agentPathReason(path) {
  const parts = path.split('/');
  const directory = parts
    .slice(0, -1)
    .find((part) => agentDirectories.includes(part.toLowerCase()));
  if (directory !== undefined)
    return `${directory}/ holds instructions for an agent tool.`;
  if (agentDirectories.includes(basename(path).toLowerCase()))
    return `${basename(path)} is read by an agent tool.`;
  const name = basename(path).toLowerCase();
  if (name === 'agents.md' && path === 'AGENTS.md') return null;
  if (name === 'agents.md')
    return 'only the root AGENTS.md is allowed, and it holds only guidelines that no tool can express.';
  if (agentFileNames.has(name))
    return `${basename(path)} is an instruction file for an agent tool.`;
  if (/\.(?:prompt|instructions|chatmode|agent)\.md$/i.test(name))
    return `${basename(path)} is a prompt file for an agent tool.`;
  if (copilotPrefixes.some((prefix) => path.startsWith(prefix)))
    return 'GitHub Copilot reads this folder as instructions.';
  return null;
}

/**
 * Whether a Markdown file may be in the repository whatever its text says.
 *
 * @param {string} path
 */
export function allowedMarkdownPath(path) {
  return allowedMarkdown.some((pattern) => pattern.test(path));
}

/**
 * The first line of the text that speaks to an agent, or `null`.
 *
 * @param {string} text
 * @returns {number | null}
 */
export function agentTextLine(text) {
  const lines = text.split('\n');
  const index = lines.findIndex((line) =>
    agentWords.test(line.replaceAll(otherWords, '')),
  );
  return index === -1 ? null : index + 1;
}

/** Forms that point a reader of the root `AGENTS.md` to another place. */
const references = [
  /\]\s*[([]/,
  /^\s*\[[^\]]+\]:/,
  /<[^>\s]+[/:.@][^>\s]*>/,
  /\b(?:https?|ftp|file):\/\/|\bwww\./i,
  /[\w.-]+\/[\w.-]|(?:^|\s)\.{0,2}\/\w/,
  /\b[\w.-]+\.(?:md|mdx|markdown|txt|rst|adoc)\b/i,
];

/**
 * Whether one line of the root `AGENTS.md` links or names another document:
 * an inline, reference or auto link, a link definition, an address, a path
 * or a document file name. The file may name itself.
 *
 * @param {string} line
 */
export function referenceInLine(line) {
  const rest = line.replace(/(?<![\w./-])AGENTS\.md\b/g, '');
  return references.some((pattern) => pattern.test(rest));
}

/**
 * The problems of the root `AGENTS.md`.
 *
 * @param {string} text
 * @returns {string[]}
 */
export function rootProblems(text) {
  /** @type {string[]} */
  const problems = [];
  const lines = text.trimEnd().split('\n');
  if (lines.length > rootLineLimit)
    problems.push(
      `AGENTS.md: ${String(lines.length)} lines. Keep it to ${String(rootLineLimit)} lines of guidelines that no tool can express.`,
    );
  lines.forEach((line, index) => {
    if (referenceInLine(line))
      problems.push(
        `AGENTS.md:${String(index + 1)}: a link or a reference to another document. Write the guideline here, or move the text to the docs for people.`,
      );
  });
  return problems;
}

/**
 * A mapping key that holds prose for the reviewer, such as `instructions`,
 * `path_instructions` or `tone_instructions`, quoted or not, in block or in
 * flow style.
 */
const reviewerKeys = [
  /(?:^|[\s{[,?-])(["'])[\w-]*instructions\1\s*:/i,
  /(?:^|[\s{[,?-])[\w-]*instructions\s*:(?=\s|$|[,}\]])/i,
];

/**
 * The first line of a CodeRabbit configuration that gives the reviewer prose
 * instructions, or `null`. A comment is left out, so a key that is only named
 * in a comment passes.
 *
 * @param {string} text
 * @returns {number | null}
 */
export function reviewerPromptLine(text) {
  const lines = text
    .split('\n')
    .map((line) => line.replace(/(?:^|\s)#.*$/, ''));
  const index = lines.findIndex((line) =>
    reviewerKeys.some((pattern) => pattern.test(line)),
  );
  return index === -1 ? null : index + 1;
}

/**
 * The files that git tracks, plus the new ones it would track, symbolic
 * links included.
 *
 * @param {string} directory
 * @returns {string[]}
 */
function listedFiles(directory) {
  const listed = spawnSync(
    'git',
    ['ls-files', '--cached', '--others', '--exclude-standard', '-z'],
    { cwd: directory, encoding: 'utf8' },
  );
  if (listed.status !== 0)
    throw new Error('git could not list the files of this tree.');
  return listed.stdout
    .split('\0')
    .filter((name) => name !== '')
    .filter(
      (name) =>
        lstatSync(resolve(directory, name), { throwIfNoEntry: false }) !==
        undefined,
    );
}

/**
 * Runs the check over one repository tree.
 *
 * @param {string} directory
 * @returns {Promise<number>} The process status.
 */
export async function main(directory) {
  const files = listedFiles(directory);
  /** @type {string[]} */
  const failures = [];
  for (const file of files) {
    const reason = agentPathReason(file);
    if (reason !== null) {
      failures.push(`${file}: ${reason}`);
      continue;
    }
    if (/^\.coderabbit\.ya?ml$/.test(file)) {
      const line = reviewerPromptLine(
        await readFile(join(directory, file), 'utf8'),
      );
      if (line !== null)
        failures.push(
          `${file}:${String(line)}: prose instructions for the review agent. Keep only configuration in this file.`,
        );
      continue;
    }
    if (file === 'AGENTS.md') {
      failures.push(
        ...rootProblems(await readFile(join(directory, file), 'utf8')),
      );
      continue;
    }
    if (!/\.mdx?$/i.test(file) || allowedMarkdownPath(file)) continue;
    if (lstatSync(join(directory, file)).isSymbolicLink()) {
      failures.push(`${file}: a link to a document outside the docs.`);
      continue;
    }
    const line = agentTextLine(await readFile(join(directory, file), 'utf8'));
    if (line !== null)
      failures.push(
        `${file}:${String(line)}: Markdown outside the docs that speaks to an agent.`,
      );
  }
  if (failures.length > 0) {
    process.stderr.write(
      [
        'Agent instruction file check failed:',
        ...failures.map((failure) => `  ${failure}`),
        lintRule,
      ].join('\n') + '\n',
    );
    return 1;
  }
  process.stdout.write(
    `Agent instruction files: none in ${String(files.length)} files.\n`,
  );
  return 0;
}

// The helpers above are imported by the unit test, so the check itself runs
// only when this file is the program.
if (import.meta.main) {
  const args = process.argv.slice(2);
  if (args.length && (args.length !== 2 || args[0] !== '--root')) {
    process.stderr.write(
      'Usage: node tools/check-agent-files.mjs [--root <directory>]\n',
    );
    process.exit(1);
  }
  process.exit(await main(resolve(args[1] ?? root)));
}
