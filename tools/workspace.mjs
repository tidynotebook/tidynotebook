import { spawnSync } from 'node:child_process';
import { globSync, lstatSync } from 'node:fs';
import { readdir, readFile } from 'node:fs/promises';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

export const root = fileURLToPath(new URL('../', import.meta.url));
const ignored = new Set([
  'node_modules',
  '.git',
  '.tooling',
  'dist',
  'coverage',
]);

/** @param {unknown} value @returns {Record<string, unknown>} */
export function record(value) {
  if (value === null || typeof value !== 'object' || Array.isArray(value))
    return {};
  return Object.fromEntries(Object.entries(value));
}

/** @param {string} file */
export async function readJson(file) {
  return record(JSON.parse(await readFile(file, 'utf8')));
}

/** @param {string} directory @returns {Promise<string[]>} */
export async function filesIn(directory) {
  const entries = await readdir(directory, { withFileTypes: true }).catch(
    (error) => {
      if (record(error).code === 'ENOENT') return [];
      throw error;
    },
  );
  const files = await Promise.all(
    entries.map(async (entry) => {
      if (ignored.has(entry.name) || entry.isSymbolicLink()) return [];
      const file = join(directory, entry.name);
      return entry.isDirectory() ? filesIn(file) : [file];
    }),
  );
  return files.flat().sort();
}

/**
 * The files that git tracks, plus the new ones it would track.
 *
 * A directory that `.gitignore` names is never opened, whoever owns it, and a
 * file that a contributor just wrote is still listed. Skip symbolic links
 * and submodules to avoid scanning the same file twice or crossing into a
 * different checkout.
 *
 * @param {string} directory
 * @returns {string[]} Paths relative to the directory.
 */
export function trackedFiles(directory) {
  const listed = spawnSync(
    'git',
    ['ls-files', '--cached', '--others', '--exclude-standard', '-z'],
    { cwd: directory, encoding: 'utf8' },
  );
  if (listed.status !== 0)
    throw new Error(
      'Tidy Notebook: git could not list the files of this tree.',
    );
  return listed.stdout
    .split('\0')
    .filter((name) => name !== '')
    .filter((name) => {
      const stats = lstatSync(resolve(directory, name), {
        throwIfNoEntry: false,
      });
      return stats !== undefined && stats.isFile();
    });
}

/**
 * Reads a JSON file of `tools/checks` at a revision, or null if it has none.
 * Older releases keep these files directly in `tools`.
 *
 * @param {string} revision
 * @param {string} path
 * @returns {unknown}
 */
export function checkDataAt(revision, path) {
  for (const candidate of [path, path.replace('tools/checks/', 'tools/')]) {
    const shown = spawnSync('git', ['show', `${revision}:${candidate}`], {
      cwd: root,
      encoding: 'utf8',
      maxBuffer: 8 * 1024 * 1024,
      timeout: 25_000,
    });
    if (shown.status === 0) return JSON.parse(shown.stdout);
    if (!/does not exist in|exists on disk, but not in/.test(shown.stderr))
      throw new Error(`git show ${revision}:${candidate} failed.`);
  }
  return null;
}

/**
 * Every workspace package of a tree: each folder of `apps` and `packages`,
 * and each folder of `tools` and of the root that has a manifest.
 *
 * @param {string} [directory]
 */
export async function workspaces(directory = root) {
  const paths = [
    ...globSync(['apps/*/', 'packages/*/'], { cwd: directory }),
    ...globSync(['tools/*/package.json', '*/package.json'], {
      cwd: directory,
    }).map(dirname),
  ].map((path) => resolve(directory, path));
  return Promise.all(
    paths.map(async (path) => ({
      path,
      manifest: await readJson(join(path, 'package.json')),
    })),
  );
}

/**
 * Runs a check as a program over this repository, or over the tree that
 * `--root <directory>` names.
 *
 * @param {(directory: string, isRepository: boolean) => number | Promise<number>} check
 * @param {string} [repository]
 */
export async function runCheck(check, repository = root) {
  const [flag, directory, ...rest] = process.argv.slice(2);
  if (flag !== undefined && (flag !== '--root' || !directory || rest.length)) {
    process.stderr.write(
      `Usage: node ${relative(process.cwd(), process.argv[1] ?? '')} [--root <directory>]\n`,
    );
    process.exitCode = 1;
    return;
  }
  process.exitCode = await check(
    resolve(directory ?? repository),
    directory === undefined,
  );
}
