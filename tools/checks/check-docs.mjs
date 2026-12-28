/**
 * Checks document integrity: relative file links, current repository paths,
 * long dashes and safe guide action names.
 * A separate root permits checks over disposable fixture trees.
 */
import { glob, readdir, readFile, stat } from 'node:fs/promises';
import { dirname, join, relative, resolve, sep } from 'node:path';
import { root } from '../workspace.mjs';

/**
 * The kinds whose pointers must still be true. The guide states what the
 * product is now, so a path in it is a claim about the tree today.
 */
export const livingKinds = ['guide'];

/** The directories of this repository that a path can start with. */
export const repositoryRoots = [
  'apps/',
  'packages/',
  'tools/',
  'docs/',
  'docker/',
];

/** The root files whose relative links are checked with the documents. */
export const linkedRootFiles = ['README.md', 'CONTRIBUTING.md'];

const otherProse = [
  'CHANGELOG.md',
  'CODE_OF_CONDUCT.md',
  'DESIGN.md',
  'SECURITY.md',
  'AGENTS.md',
  '.github/ISSUE_TEMPLATE/*.md',
  '.github/PULL_REQUEST_TEMPLATE.md',
];

/** @param {string} text */
export function hasLongDash(text) {
  return /[\u2013\u2014]/u.test(text);
}

/** @param {string} path @param {string} text */
function longDashFailures(path, text) {
  return text
    .split('\n')
    .flatMap((line, index) =>
      hasLongDash(line)
        ? [`${path}:${index + 1}: Use a hyphen or rewrite the sentence.`]
        : [],
    );
}

/**
 * Lists every `.md` file under a directory, as repository relative paths.
 *
 * @param {string} directory
 * @param {string} base
 * @returns {Promise<string[]>}
 */
async function listMarkdown(directory, base) {
  const entries = await readdir(directory, { withFileTypes: true }).catch(
    () => [],
  );
  /** @type {string[]} */
  const found = [];
  for (const entry of entries) {
    const full = join(directory, entry.name);
    if (entry.isDirectory()) found.push(...(await listMarkdown(full, base)));
    else if (entry.name.endsWith('.md'))
      found.push(relative(base, full).split(sep).join('/'));
  }
  return found.sort();
}

/**
 * Lists the link targets of one document that address another file.
 *
 * @param {string} text
 * @returns {string[]}
 */
export function relativeLinks(text) {
  const withoutFences = text.replace(/^ {0,3}(`{3,}|~{3,})[\s\S]*?\1/gm, '');
  const withoutCode = withoutFences.replace(/`[^`\n]*`/g, '');
  /** @type {string[]} */
  const targets = [];
  for (const match of withoutCode.matchAll(/\[[^\]]*\]\(([^)\s]+)\)/g)) {
    const target = match[1] ?? '';
    if (/^[a-z][a-z0-9+.-]*:/i.test(target)) continue;
    if (target.startsWith('#')) continue;
    const path = target.split('#')[0];
    if (path) targets.push(path);
  }
  return targets;
}

/**
 * The names of a move to Trash that the application does not show.
 *
 * Each one is the bold name of a control, as a guide page writes it. The
 * application names the action Move to Trash on every surface, from
 * `apps/web/src/lib/note-menu.ts`.
 */
export const retiredActionNames = [
  '**Delete note**',
  '**Delete folder**',
  '**Delete this note**',
];

/**
 * The names of a control on a guide page that the application does not show.
 *
 * @param {string} text
 * @returns {{ line: number; name: string }[]}
 */
export function retiredNames(text) {
  /** @type {{ line: number; name: string }[]} */
  const found = [];
  text.split('\n').forEach((line, index) => {
    for (const name of retiredActionNames)
      if (line.includes(name)) found.push({ line: index + 1, name });
  });
  return found;
}

/**
 * The style problems of one guide page.
 *
 * A page starts with its task, not with its reader, so an audience line is
 * refused. The product is Tidy Notebook: the old code name may appear only as
 * an exact identifier inside code, until the code renames it.
 *
 * @param {string} text
 * @returns {{ line: number; problem: string }[]}
 */
export function styleProblems(text) {
  /** @type {{ line: number; problem: string }[]} */
  const found = [];
  let fence = '';
  text.split('\n').forEach((line, index) => {
    const marker = /^ {0,3}(`{3,}|~{3,})/.exec(line)?.[1];
    if (marker !== undefined && (fence === '' || marker.startsWith(fence))) {
      fence = fence === '' ? marker : '';
      return;
    }
    if (fence !== '') return;
    const prose = line.replace(/`[^`]*`/g, '');
    if (/\bThis page is for\b/i.test(prose))
      found.push({
        line: index + 1,
        problem: 'Start with the task. Remove the audience line.',
      });
    if (/notesapp/i.test(prose))
      found.push({
        line: index + 1,
        problem:
          'Write Tidy Notebook. Use notesapp only as an exact identifier in code.',
      });
  });
  return found;
}

/**
 * The repository paths that one document names inside a code span.
 *
 * A path is a value in backticks that starts with a directory of this
 * repository. A directory ends with `/` and a file does not, so both shapes
 * are answered and the caller checks whichever it finds.
 *
 * @param {string} text
 * @returns {{ path: string; line: number }[]}
 */
export function namedPaths(text) {
  /** @type {{ path: string; line: number }[]} */
  const found = [];
  const lines = text.split('\n');
  for (const [index, line] of lines.entries()) {
    for (const match of line.matchAll(/`([^`\s]+)`/g)) {
      const value = match[1] ?? '';
      if (!repositoryRoots.some((prefix) => value.startsWith(prefix))) continue;
      // A path with a placeholder in it names a shape and not a file.
      if (/[<>*]/.test(value)) continue;
      found.push({ path: value, line: index + 1 });
    }
  }
  return found;
}

/**
 * Runs the check over one repository tree.
 *
 * @param {string} directory
 * @returns {Promise<number>} The process status.
 */
export async function main(directory) {
  /** @type {string[]} */
  const failures = [];
  const documents = await listMarkdown(join(directory, 'docs'), directory);
  if (documents.length === 0)
    failures.push('docs/: no document. The documentation tree is missing.');
  /** @type {{ path: string; text: string }[]} */
  const linked = [];
  for (const path of documents) {
    const inside = path.slice('docs/'.length);
    const parts = inside.split('/');
    const kind = parts.length === 1 ? 'index' : (parts[0] ?? '');
    const text = await readFile(join(directory, path), 'utf8');
    linked.push({ path, text });
    if (livingKinds.includes(kind)) {
      for (const named of namedPaths(text)) {
        const target = resolve(directory, named.path);
        const found = await stat(target).then(
          () => true,
          () => false,
        );
        if (!found)
          failures.push(
            `${path}:${named.line}: the path "${named.path}" names no file. A document points at code by path.`,
          );
      }
    }
    if (kind === 'guide') {
      for (const retired of retiredNames(text))
        failures.push(
          `${path}:${String(retired.line)}: ${retired.name} names an action the application calls Move to Trash.`,
        );
      for (const style of styleProblems(text))
        failures.push(`${path}:${String(style.line)}: ${style.problem}`);
    }
  }
  for (const name of linkedRootFiles) {
    const text = await readFile(join(directory, name), 'utf8').catch(
      () => null,
    );
    if (text === null) failures.push(`${name}: missing.`);
    else linked.push({ path: name, text });
  }
  for (const { path, text } of linked)
    failures.push(...longDashFailures(path, text));
  for await (const file of glob(otherProse, {
    cwd: directory,
    exclude: [
      '**/node_modules',
      '**/dist',
      '.git',
      '.local-app',
      '.tooling',
      '.worktrees',
    ],
    withFileTypes: true,
  })) {
    if (!file.isFile()) continue;
    const full = join(file.parentPath, file.name);
    const path = relative(directory, full).split(sep).join('/');
    failures.push(...longDashFailures(path, await readFile(full, 'utf8')));
  }
  for (const { path, text } of linked)
    for (const target of relativeLinks(text)) {
      const resolved = resolve(directory, dirname(path), target);
      const found = await stat(resolved).then(
        () => true,
        () => false,
      );
      if (!found)
        failures.push(`${path}: the link "${target}" resolves to no file.`);
    }
  if (failures.length > 0) {
    process.stderr.write(
      [
        'Documentation check failed:',
        ...failures.map((failure) => `  ${failure}`),
      ].join('\n') + '\n',
    );
    return 1;
  }
  process.stdout.write(
    `Documents: ${documents.length} Markdown files under docs/ passed integrity checks.\n`,
  );
  return 0;
}

// The helpers above are imported by the unit test, so the check itself runs
// only when this file is the program.
if (import.meta.main) {
  const args = process.argv.slice(2);
  if (args.length && (args.length !== 2 || args[0] !== '--root')) {
    process.stderr.write(
      'Usage: node tools/checks/check-docs.mjs [--root <directory>]\n',
    );
    process.exit(1);
  }
  process.exit(await main(resolve(args[1] ?? root)));
}
