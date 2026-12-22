/**
 * Markdown file check.
 *
 * The repository holds only the Markdown that the product or the platform
 * needs. Decision records, designs, runbooks, process notes and instructions
 * for agents are kept outside the repository. This check refuses every `.md`
 * or `.mdx` file that git tracks, or would track, outside the list below.
 *
 * A separate root permits a disposable negative check without the real tree,
 * in the same shape as `tools/checks/check-docs.mjs`.
 */
import { spawnSync } from 'node:child_process';
import { resolve } from 'node:path';
import { root } from '../workspace.mjs';

/** The Markdown that may be in the repository. */
export const allowedMarkdown = [
  /^(?:AGENTS|CHANGELOG|CODE_OF_CONDUCT|CONTRIBUTING|README|SECURITY)\.md$/,
  /(?:^|\/)LICENSE(?:[.-][^/]*)?\.md$/,
  /(?:^|\/)THIRD_PARTY_LICENSES\.md$/,
  /^docs\/guide\/[^/].*\.mdx?$/,
  /^integrations\/[^/].*\.mdx?$/,
  /^\.github\/ISSUE_TEMPLATE\/[^/]+\.md$/,
  /^\.github\/PULL_REQUEST_TEMPLATE\.md$/,
];

/**
 * Whether a path is a Markdown file.
 *
 * @param {string} path
 */
export function isMarkdown(path) {
  return /\.mdx?$/i.test(path);
}

/**
 * Whether a Markdown file may be in the repository.
 *
 * @param {string} path A path relative to the repository root.
 */
export function allowedMarkdownPath(path) {
  return allowedMarkdown.some((pattern) => pattern.test(path));
}

/**
 * The files that git tracks, plus the new ones it would track.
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
  return listed.stdout.split('\0').filter((name) => name !== '');
}

/**
 * Runs the check over one repository tree.
 *
 * @param {string} directory
 * @returns {number} The process status.
 */
export function main(directory) {
  const files = listedFiles(directory);
  const refused = files.filter(
    (file) => isMarkdown(file) && !allowedMarkdownPath(file),
  );
  if (refused.length > 0) {
    process.stderr.write(
      [
        'Markdown file check failed:',
        ...refused.map((file) => `  ${file}: not on the Markdown allowlist.`),
        'Keep decisions, designs, runbooks and process notes outside the repository. The allowlist is in tools/checks/check-markdown-files.mjs.',
      ].join('\n') + '\n',
    );
    return 1;
  }
  process.stdout.write(
    `Markdown files: ${String(files.filter(isMarkdown).length)} on the allowlist.\n`,
  );
  return 0;
}

// The helpers above are imported by the unit test, so the check itself runs
// only when this file is the program.
if (import.meta.main) {
  const args = process.argv.slice(2);
  if (args.length && (args.length !== 2 || args[0] !== '--root')) {
    process.stderr.write(
      'Usage: node tools/checks/check-markdown-files.mjs [--root <directory>]\n',
    );
    process.exit(1);
  }
  process.exit(main(resolve(args[1] ?? root)));
}
