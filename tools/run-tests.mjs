import { spawnSync } from 'node:child_process';
import { globSync, readFileSync, writeFileSync } from 'node:fs';
import { relative, resolve } from 'node:path';
import { parseArgs } from 'node:util';
import { unmeasuredCopies } from './coverage-sources.mjs';
import { record, root, trackedFiles } from './workspace.mjs';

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
export const fileOverhead = 0.3;
const unmeasured = 0.5;

/** @returns {{ unit: Record<string, number> }} */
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
  return { unit: seconds(data.unit) };
}

/** Assign the longest files first, each to the shard with the least time.
 * @param {string[]} files Paths relative to the repository root.
 * @param {string | undefined} shard
 * @param {Record<string, number>} [seconds] Measured seconds by path. */
export function selectedTests(files, shard, seconds = readTimings().unit) {
  const ordered = [...files]
    .sort()
    .map((file) => ({
      file,
      seconds: seconds[file] ?? unmeasured,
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
    const next = schedule.reduce((best, item) =>
      item.seconds < best.seconds ? item : best,
    );
    next.files.push(file);
    next.seconds += seconds;
  }
  return schedule[index - 1]?.files ?? [];
}

/** @param {string} [directory]
 * @returns {string[]} Paths relative to the directory. */
export function testFiles(directory = root) {
  return [
    ...new Set(
      unitPatterns.flatMap((pattern) => globSync(pattern, { cwd: directory })),
    ),
  ].sort();
}

/**
 * Seconds of each file from a JUnit report of the node test runner: the time
 * of its top-level tests plus the file overhead. A file at or below the
 * unmeasured default is left out, so it takes that default.
 * @param {string} report */
export function junitSeconds(report) {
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
      totals[name] = (totals[name] ?? fileOverhead) + pending.seconds;
      pending = undefined;
    }
  }
  /** @type {[string, number][]} */
  const measured = Object.entries(totals)
    .filter(([, value]) => value > unmeasured)
    .map(([name, value]) => [name, Math.round(value * 10) / 10]);
  measured.sort((left, right) => left[0].localeCompare(right[0]));
  return Object.fromEntries(measured);
}

/**
 * The processes that a test starts write to the same coverage report, so they
 * must load the same files as the test.
 */
function coverageEnvironment() {
  const hook = new URL('coverage-hook.mjs', import.meta.url).href;
  return {
    ...process.env,
    // This variable replaces the node options of the config file.
    NODE_OPTIONS: `${process.env.NODE_OPTIONS ?? ''} --enable-source-maps --disable-warning=ExperimentalWarning --import=${hook}`,
  };
}

const usage =
  'Usage: node tools/run-tests.mjs unit [--shard=index/count] [--lcov=file]\n' +
  '       node tools/run-tests.mjs timings unit [--print] <junit.xml>...';

if (import.meta.main) {
  const [command, ...args] = process.argv.slice(2);
  if (command === 'timings') {
    const [timed, ...rest] = args;
    const print = rest[0] === '--print';
    const reports = print ? rest.slice(1) : rest;
    if (timed !== 'unit' || reports.length === 0) throw new Error(usage);
    const seconds = junitSeconds(
      reports.map((report) => readFileSync(report, 'utf8')).join('\n'),
    );
    if (print)
      process.stdout.write(JSON.stringify(seconds, undefined, 2) + '\n');
    else {
      const timings = readTimings();
      timings.unit = seconds;
      writeFileSync(timingsFile, JSON.stringify(timings, undefined, 2) + '\n');
    }
  } else {
    const { values } = parseArgs({
      args,
      options: {
        shard: { type: 'string', multiple: true },
        lcov: { type: 'string' },
      },
    });
    const { shard: [shard, ...otherShards] = [], lcov } = values;
    if (command !== 'unit' || otherShards.length > 0) throw new Error(usage);
    const files = selectedTests(testFiles(), shard);
    const report = process.env.TIDYNOTEBOOK_TEST_REPORT || undefined;
    if (files.length > 0) {
      const result = spawnSync(
        process.execPath,
        [
          '--config-file=' + resolve(root, 'node-test.config.json'),
          ...(lcov === undefined && process.env.TIDYNOTEBOOK_COVERAGE === 'off'
            ? ['--no-experimental-test-coverage']
            : []),
          ...(lcov === undefined
            ? []
            : [
                ...unmeasuredCopies(trackedFiles(root), root).map(
                  (pattern) => `--test-coverage-exclude=${pattern}`,
                ),
                '--test-reporter=lcov',
                `--test-reporter-destination=${resolve(lcov)}`,
                '--test-reporter=dot',
                '--test-reporter-destination=stdout',
              ]),
          ...(report === undefined
            ? []
            : [
                ...(lcov === undefined
                  ? [
                      '--test-reporter=spec',
                      '--test-reporter-destination=stdout',
                    ]
                  : []),
                '--test-reporter=junit',
                `--test-reporter-destination=${report}`,
              ]),
          ...files,
        ],
        {
          cwd: root,
          stdio: 'inherit',
          env: lcov === undefined ? process.env : coverageEnvironment(),
        },
      );
      if (result.error) process.stderr.write(`${result.error.message}\n`);
      process.exitCode = result.status ?? 1;
    } else process.stdout.write(`No unit tests are selected for this shard.\n`);
  }
}
