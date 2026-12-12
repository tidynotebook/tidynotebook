import { spawnSync } from 'node:child_process';
import { globSync, readFileSync, writeFileSync } from 'node:fs';
import { basename, relative, resolve } from 'node:path';
import { filesIn, record, root } from './workspace.mjs';

export const unitPatterns = [
  'apps/*/src/**/*.test.{ts,mjs}',
  'packages/*/src/**/*.test.{ts,mjs}',
  'tools/*.test.{ts,mjs}',
  'tools/sdk-codegen/src/**/*.test.{ts,mjs}',
];

const timingsFile = resolve(root, 'tools/test-timings.json');

/**
 * Seconds that a file costs above the time of its tests: process start,
 * imports and module setup.
 */
export const fileOverhead = { unit: 0.3, integration: 1.2 };
const unmeasured = { unit: 0.5, integration: 2.5 };

/** @typedef {'unit' | 'integration'} Kind */

/** @returns {Record<Kind, Record<string, number>>} */
function readTimings() {
  const data = record(JSON.parse(readFileSync(timingsFile, 'utf8')));
  /** @param {unknown} value */
  const seconds = (value) =>
    Object.fromEntries(
      Object.entries(record(value)).filter(
        /** @returns {entry is [string, number]} */
        (entry) => typeof entry[1] === 'number',
      ),
    );
  return { unit: seconds(data.unit), integration: seconds(data.integration) };
}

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

/** Assign the longest files first, each to the shard with the least time.
 * @param {string[]} files Paths relative to the repository root.
 * @param {string | undefined} shard
 * @param {Kind} [kind]
 * @param {Record<string, number>} [seconds] Measured seconds by path. */
export function selectedTests(
  files,
  shard,
  kind = 'integration',
  seconds = readTimings()[kind],
) {
  const ordered = [...files]
    .sort()
    .map((file) => ({
      file,
      seconds: seconds[file] ?? unmeasured[kind],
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

/** @param {Kind} kind @param {string} [directory]
 * @returns {Promise<string[]>} Paths relative to the directory. */
export async function testFiles(kind, directory = root) {
  if (kind === 'unit')
    return [
      ...new Set(
        unitPatterns.flatMap((pattern) =>
          globSync(pattern, { cwd: directory }),
        ),
      ),
    ].sort();
  return (await filesIn(resolve(directory, 'tests/integration')))
    .filter((file) => /\.test\.(?:ts|mjs)$/.test(file))
    .map((file) => relative(directory, file));
}

/**
 * Seconds of each file from a JUnit report of the node test runner: the time
 * of its top-level tests plus the file overhead of its kind. A file at or
 * below the unmeasured default is left out, so it takes that default.
 * @param {string} report
 * @param {Kind} kind */
export function junitSeconds(report, kind) {
  /** @type {Record<string, number>} */
  const totals = {};
  /** @type {{seconds: number} | undefined} */
  let pending;
  for (const line of report.split('\n')) {
    const file = /\sfile="([^"]+)"/.exec(line)?.[1];
    const time = /\stime="([\d.]+)"/.exec(line)?.[1];
    const top = /^\t<test(?:case|suite)\s/.test(line);
    if (top && time !== undefined) pending = { seconds: Number(time) };
    if (pending !== undefined && file !== undefined) {
      const name = relative(root, file);
      totals[name] = (totals[name] ?? fileOverhead[kind]) + pending.seconds;
      pending = undefined;
    }
  }
  /** @type {[string, number][]} */
  const measured = Object.entries(totals)
    .filter(([, value]) => value > unmeasured[kind])
    .map(([name, value]) => [name, Math.round(value * 10) / 10]);
  measured.sort((left, right) => left[0].localeCompare(right[0]));
  return Object.fromEntries(measured);
}

const usage =
  'Usage: node tools/run-tests.mjs unit|integration [--shard=index/count]\n' +
  '       node tools/run-tests.mjs timings unit|integration [--print] <junit.xml>...';

if (import.meta.main) {
  const [kind, ...args] = process.argv.slice(2);
  if (kind === 'timings') {
    const [timed, ...rest] = args;
    const print = rest[0] === '--print';
    const reports = print ? rest.slice(1) : rest;
    if ((timed !== 'unit' && timed !== 'integration') || reports.length === 0)
      throw new Error(usage);
    const seconds = junitSeconds(
      reports.map((report) => readFileSync(report, 'utf8')).join('\n'),
      timed,
    );
    if (print)
      process.stdout.write(JSON.stringify(seconds, undefined, 2) + '\n');
    else {
      const timings = readTimings();
      timings[timed] = seconds;
      writeFileSync(timingsFile, JSON.stringify(timings, undefined, 2) + '\n');
    }
  } else {
    if (
      (kind !== 'unit' && kind !== 'integration') ||
      args.length > 1 ||
      (args[0] !== undefined && !args[0].startsWith('--shard='))
    )
      throw new Error(usage);
    const files = selectedTests(
      await testFiles(kind),
      args[0]?.slice('--shard='.length),
      kind,
    );
    const report = process.env.TIDYNOTEBOOK_TEST_REPORT || undefined;
    if (files.length > 0) {
      const result = spawnSync(
        process.execPath,
        [
          '--config-file=' + resolve(root, 'node-test.config.json'),
          ...(process.env.TIDYNOTEBOOK_COVERAGE === 'off'
            ? ['--no-experimental-test-coverage']
            : []),
          ...(report === undefined
            ? []
            : [
                '--test-reporter=spec',
                '--test-reporter-destination=stdout',
                '--test-reporter=junit',
                `--test-reporter-destination=${report}`,
              ]),
          ...files,
        ],
        { cwd: root, stdio: 'inherit' },
      );
      if (result.error) process.stderr.write(`${result.error.message}\n`);
      process.exitCode = result.status ?? 1;
    } else
      process.stdout.write(`No ${kind} tests are selected for this shard.\n`);
  }
}
