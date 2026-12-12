import { spawnSync } from 'node:child_process';
import { basename, resolve } from 'node:path';
import { filesIn, root } from './workspace.mjs';

const integrationSeconds = new Map([
  ['attachments.test.ts', 8],
  ['connected-apps.test.ts', 6],
  ['docs-site.test.ts', 9],
  ['editor-undo-redo.test.ts', 4],
  ['export.test.ts', 27],
  ['mcp-conformance.test.ts', 6],
  ['mcp-endpoint.test.ts', 42],
  ['monthly-limits.test.ts', 9],
  ['notification-worker.test.ts', 8],
  ['oauth-authorization.test.ts', 11],
  ['oauth-startup.test.ts', 15],
  ['open-registration.test.ts', 5],
  ['operations.test.ts', 29],
  ['operator.test.ts', 5],
  ['revisions.test.ts', 15],
  ['settings-modal.test.ts', 19],
  ['shutdown.test.ts', 8],
  ['snapshots.test.ts', 5],
  ['storage.test.ts', 5],
  ['sync-notices-browser.test.ts', 6],
  ['sync.test.ts', 42],
  ['welcome-note.test.ts', 5],
]);

/**
 * Files that restart PostgreSQL, terminate its backends or hold many
 * connections, and files whose module setup cannot survive that load. The
 * pools of a test give up on a new connection after 1000 ms, so a setup
 * sign-in on the same runner as these files can fail with no session.
 */
const databaseDisruptors = new Set([
  'concurrent-migrations.test.ts',
  'database-restart.test.ts',
  'pool.test.ts',
]);
const disruptionSensitive = new Set(['import-parts.test.ts']);

/** Whether two files must run in different shards when the count allows it.
 * @param {string} left
 * @param {string} right */
function keptApart(left, right) {
  return (
    (databaseDisruptors.has(left) && disruptionSensitive.has(right)) ||
    (disruptionSensitive.has(left) && databaseDisruptors.has(right))
  );
}

/** Assign the longest files first. Short and new files share the same default
 * weight so the schedule can include them without a timing entry.
 * @param {string[]} files
 * @param {string | undefined} shard */
export function selectedTests(files, shard) {
  const ordered = [...files]
    .sort()
    .map((file) => ({
      file,
      seconds: integrationSeconds.get(basename(file)) ?? 1,
    }))
    .sort((left, right) => right.seconds - left.seconds);
  if (shard === undefined) return ordered.map(({ file }) => file);
  const [index = 0, count = 0] = shard.split('/').map(Number);
  if (
    !/^[1-9]\d*\/[1-9]\d*$/.test(shard) ||
    !Number.isSafeInteger(index) ||
    !Number.isSafeInteger(count) ||
    index > count
  )
    throw new Error('Give a shard as index/count with index within count.');
  /** @type {{seconds: number, files: string[]}[]} */
  const schedule = Array.from(
    { length: Math.min(count, files.length) },
    () => ({
      seconds: 0,
      files: [],
    }),
  );
  for (const { file, seconds } of ordered) {
    const name = basename(file);
    const apart = schedule.filter(
      (item) => !item.files.some((other) => keptApart(name, basename(other))),
    );
    const next = (apart.length > 0 ? apart : schedule).reduce((best, item) =>
      item.seconds < best.seconds ? item : best,
    );
    next.files.push(file);
    next.seconds += seconds;
  }
  return schedule[index - 1]?.files ?? [];
}

if (import.meta.main) {
  const [kind, ...args] = process.argv.slice(2);
  if (
    kind !== 'integration' ||
    args.length > 1 ||
    (args[0] !== undefined && !args[0].startsWith('--shard='))
  )
    throw new Error(
      'Usage: node tools/run-tests.mjs integration [--shard=index/count]',
    );
  const candidates = (await filesIn(resolve(root, 'tests/integration'))).filter(
    (file) => /\.test\.(?:ts|mjs)$/.test(file),
  );
  const files = selectedTests(candidates, args[0]?.slice('--shard='.length));
  if (files.length > 0) {
    const result = spawnSync(
      process.execPath,
      [
        '--config-file=' + resolve(root, 'node-test.config.json'),
        ...(process.env.TIDYNOTEBOOK_COVERAGE === 'off'
          ? ['--no-experimental-test-coverage']
          : []),
        ...files,
      ],
      { cwd: root, stdio: 'inherit' },
    );
    if (result.error) process.stderr.write(`${result.error.message}\n`);
    process.exitCode = result.status ?? 1;
  } else
    process.stdout.write('No integration tests are selected for this shard.\n');
}
