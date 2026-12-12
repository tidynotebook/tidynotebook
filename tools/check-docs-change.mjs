/**
 * Fails a pull request that changes a user-facing surface without a change
 * to the guide.
 *
 * A user-facing surface is a path that decides what a person or a program
 * sees: the routes, the MCP tools, the API contract, the server settings,
 * the Compose files, the pages and menus of Settings, and the analytics
 * catalog. A change that needs no guide change says so with the marker
 * `[no docs needed]` in the pull request body.
 *
 * Usage, in a pull request checkout with the merge commit as HEAD:
 * `PR_BODY="..." node tools/check-docs-change.mjs [base]`. The base defaults
 * to `HEAD^1`, the tip of the target branch.
 */
import { execFileSync } from 'node:child_process';

/** The paths whose change can change what a reader of the guide sees. */
export const userFacingPaths = [
  /^apps\/server\/src\/routes\//,
  /^apps\/server\/src\/mcp\//,
  /^apps\/server\/src\/config\.ts$/,
  /^packages\/api-contract\/openapi\.yaml$/,
  /^\.env\.example$/,
  /^docker-compose\.yml$/,
  /^deploy\/compose\.yaml$/,
  /^docker\/compose\.[^/]+\.yaml$/,
  /^apps\/web\/src\/lib\/(?:page-sections|settings-routes|note-menu)\.ts$/,
  /^packages\/core\/src\/analytics\/catalog\.ts$/,
];

/** The marker that states that a change needs no guide change. */
export const noDocsMarker = /\[no docs needed\]/i;

/** @param {string} path */
function isTest(path) {
  return /\.test\.[cm]?[jt]s$/.test(path) || path.includes('/fixtures/');
}

/**
 * The problem of one change, or `null` when the change passes.
 *
 * @param {readonly string[]} paths The changed paths.
 * @param {string} body The pull request body.
 * @returns {string | null}
 */
export function docsChangeProblem(paths, body) {
  const surfaces = paths.filter(
    (path) =>
      !isTest(path) && userFacingPaths.some((pattern) => pattern.test(path)),
  );
  if (surfaces.length === 0) return null;
  if (paths.some((path) => path.startsWith('docs/guide/'))) return null;
  if (noDocsMarker.test(body)) return null;
  return [
    'This change touches user-facing paths and no page of docs/guide/:',
    ...surfaces.map((path) => `  ${path}`),
    'Update the guide, or add "[no docs needed]" to the pull request body.',
  ].join('\n');
}

if (import.meta.main) {
  const base = process.argv[2] ?? 'HEAD^1';
  const paths = execFileSync(
    'git',
    ['diff', '--name-only', '--no-renames', '-z', base, 'HEAD'],
    { encoding: 'utf8', timeout: 30_000 },
  )
    .split('\0')
    .filter(Boolean);
  const problem = docsChangeProblem(paths, process.env.PR_BODY ?? '');
  if (problem !== null) {
    process.stderr.write(`${problem}\n`);
    process.exit(1);
  }
  process.stdout.write(
    `Docs change check: ${String(paths.length)} changed paths passed.\n`,
  );
}
