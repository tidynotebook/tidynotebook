import { existsSync, readFileSync } from 'node:fs';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { withoutTypes } from './workspace.mjs';

/**
 * The one file to load for a module of this repository.
 *
 * A test loads its own package from `src` and other packages from `dist`. When
 * one run loads both copies of a file, the coverage report of Node keeps the
 * lines of only one of them, and the choice changes between runs. Node cannot
 * load every file from `src`, so the others always come from `dist`.
 * @param {string} url
 * @param {(url: string) => string | undefined} read The text, if it exists.
 * @returns {string}
 */
export function measuredUrl(url, read) {
  const [, project, path = ''] =
    /^(file:.*\/(?:packages|apps)\/[^/]+)\/(?:src|dist)\/(.+)\.(?:js|tsx?)$/.exec(
      url,
    ) ?? [];
  if (project === undefined || /\.(?:test|d)$/.test(path)) return url;
  const source = `${project}/src/${path}.ts`;
  const text = path.startsWith('generated/') ? undefined : read(source);
  if (text !== undefined && withoutTypes(text) !== undefined) return source;
  const built = `${project}/dist/${path}.js`;
  return read(built) === undefined ? url : built;
}

/** @param {string} url */
export function readUrl(url) {
  const path = fileURLToPath(url);
  return existsSync(path) ? readFileSync(path, 'utf8') : undefined;
}

/**
 * The built copies of the files that load from `src`, one pattern for each
 * package. A test can start a process without the loader hook, and that
 * process reports the built copies.
 * @param {string[]} files Paths relative to the directory.
 * @param {string} directory
 * @param {(url: string) => string | undefined} [read]
 * @returns {string[]}
 */
export function unmeasuredCopies(files, directory, read = readUrl) {
  /** @type {Map<string, string[]>} */
  const copies = new Map();
  for (const file of files) {
    const [, project, path] =
      /^((?:packages|apps)\/[^/]+)\/src\/(.+)\.ts$/.exec(file) ?? [];
    if (project === undefined || path === undefined) continue;
    const built = pathToFileURL(`${directory}/${project}/dist/${path}.js`).href;
    if (measuredUrl(built, read) === built) continue;
    copies.set(project, [...(copies.get(project) ?? []), path]);
  }
  return [...copies].map(
    ([project, paths]) => `${project}/dist/{${paths.join(',')},}.js`,
  );
}
