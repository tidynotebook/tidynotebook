import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { stripTypeScriptTypes } from 'node:module';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { record, root, trackedFiles } from '../workspace.mjs';

const baselineFile = 'tools/ci/coverage-baseline.json';

/**
 * Percent points that a number can be below the recorded one. V8 reports a few
 * lines after a `catch` as open or covered by the tests that share a run, so
 * the merged shards read up to 0.1 lower than one run of all tests.
 */
const noise = 0.1;

const usage = `Usage: node tools/ci/coverage.mjs [--update] [<report.lcov>...]

Runs the unit tests with coverage and fails when a package covers fewer lines
than tools/ci/coverage-baseline.json records. Give the reports of all shards to
merge them in place of a test run. To write the report of one shard:
  node tools/ci/run-tests.mjs unit --shard=1/3 --lcov=1.lcov

--update  Records the higher numbers. It never records a lower one.
`;

/** @typedef {Map<string, Map<number, boolean>>} Lines */
/** @typedef {{ file: string, open: number }} OpenFile */
/** @typedef {{ percent: number, files: OpenFile[] }} PackageCoverage */

/**
 * The lines of each file, where a line is covered when one report covers it.
 * @param {string[]} reports
 * @returns {Lines}
 */
export function mergeReports(reports) {
  /** @type {Lines} */
  const files = new Map();
  for (const report of reports) {
    /** @type {Map<number, boolean>} */
    let lines = new Map();
    for (const row of report.split('\n')) {
      if (row.startsWith('SF:')) {
        const file = row.slice(3);
        const known = files.get(file);
        if (known === undefined) {
          lines = new Map();
          files.set(file, lines);
        } else lines = known;
        continue;
      }
      const [, line, hits] = /^DA:(\d+),(\d+)/.exec(row) ?? [];
      if (line === undefined) continue;
      lines.set(
        Number(line),
        lines.get(Number(line)) === true || Number(hits) > 0,
      );
    }
  }
  return files;
}

/** @param {string} file @returns {string | undefined} */
export function packageOf(file) {
  if (
    !/\.(?:ts|tsx|mjs)$/.test(file) ||
    /\.(?:test|d)\.(?:ts|tsx|mjs)$/.test(file) ||
    file.includes('/generated/')
  )
    return undefined;
  return /^((?:apps|packages)\/[^/]+)\/src\//.exec(file)?.[1];
}

/**
 * The lines that can run. A file that holds only types has none, so a new one
 * does not lower the number of its package.
 * @param {string} file @param {string} source
 */
export function runnableLines(file, source) {
  return (file.endsWith('.ts') ? stripTypeScriptTypes(source) : source)
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .split('\n')
    .filter((line) => !/^\s*(?:\/\/.*|;)?\s*$/.test(line)).length;
}

/**
 * No report names a file that no test loads, so its lines count as open.
 * @param {Lines} lines
 * @param {string[]} files
 * @param {(file: string) => string} read
 * @returns {Record<string, PackageCoverage>}
 */
export function packageCoverage(lines, files, read) {
  /** @type {Map<string, { total: number, files: OpenFile[] }>} */
  const packages = new Map();
  for (const file of files) {
    const name = packageOf(file);
    if (name === undefined) continue;
    const entry = packages.get(name) ?? { total: 0, files: [] };
    packages.set(name, entry);
    const known = lines.get(file);
    const total = known?.size ?? runnableLines(file, read(file));
    const covered =
      known === undefined ? 0 : [...known.values()].filter(Boolean).length;
    entry.total += total;
    if (covered < total) entry.files.push({ file, open: total - covered });
  }
  return Object.fromEntries(
    [...packages]
      .filter(([, { total }]) => total > 0)
      .map(([name, entry]) => {
        const open = entry.files.reduce((sum, item) => sum + item.open, 0);
        return /** @type {const} */ ([
          name,
          {
            percent:
              Math.floor(((entry.total - open) / entry.total) * 1000) / 10,
            files: entry.files.sort((left, right) => right.open - left.open),
          },
        ]);
      })
      .sort(([left], [right]) => left.localeCompare(right)),
  );
}

/** @param {string} text @returns {Record<string, number>} */
export function parseBaseline(text) {
  return Object.fromEntries(
    Object.entries(record(JSON.parse(text))).filter(
      /** @returns {entry is [string, number]} */
      (entry) => typeof entry[1] === 'number',
    ),
  );
}

/**
 * @param {Record<string, PackageCoverage>} current
 * @param {Record<string, number>} baseline
 * @returns {string[]}
 */
export function coverageProblems(current, baseline) {
  return Object.entries(current).flatMap(([name, { percent, files }]) => {
    const recorded = baseline[name];
    if (recorded === undefined)
      return [`${name} has no recorded number. Run with --update.`];
    if (Math.round((recorded - percent) * 10) <= noise * 10) return [];
    const open = files
      .slice(0, 5)
      .map(({ file, open }) => `    ${file}: ${open} lines`)
      .join('\n');
    return [
      `${name} covers ${percent}% of its lines, and ${recorded}% is recorded. Add tests for your change. Most open lines:\n${open}`,
    ];
  });
}

/**
 * @param {Record<string, number>} baseline
 * @param {Record<string, number>} main The numbers on origin/main.
 * @param {Record<string, PackageCoverage>} current
 * @returns {string[]}
 */
export function loweredNumbers(baseline, main, current) {
  return Object.entries(main).flatMap(([name, recorded]) =>
    name in current && (baseline[name] ?? 0) < recorded
      ? [`${baselineFile} lowers ${name} below the ${recorded}% of main.`]
      : [],
  );
}

/**
 * @param {Record<string, PackageCoverage>} current
 * @param {Record<string, number>} baseline
 */
export function raisedBaseline(current, baseline) {
  return Object.fromEntries(
    Object.entries(current).map(([name, { percent }]) => [
      name,
      Math.max(percent, baseline[name] ?? 0),
    ]),
  );
}

/** @returns {string} */
function measure() {
  const directory = mkdtempSync(join(tmpdir(), 'tidynotebook-coverage-'));
  try {
    const report = join(directory, 'unit.lcov');
    const run = spawnSync(
      process.execPath,
      [resolve(root, 'tools/ci/run-tests.mjs'), 'unit', `--lcov=${report}`],
      { cwd: root, stdio: 'inherit' },
    );
    if (run.status !== 0) process.exit(run.status ?? 1);
    return readFileSync(report, 'utf8');
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
}

/** @returns {Record<string, number>} */
function mainBaseline() {
  const shown = spawnSync('git', ['show', `origin/main:${baselineFile}`], {
    cwd: root,
    encoding: 'utf8',
  });
  return shown.status === 0 ? parseBaseline(shown.stdout) : {};
}

if (import.meta.main) {
  const args = process.argv.slice(2);
  const update = args.includes('--update');
  const reports = args.filter((arg) => arg !== '--update');
  if (reports.some((arg) => arg.startsWith('-'))) {
    process.stderr.write(usage);
    process.exit(2);
  }
  const lines = mergeReports(
    reports.length === 0
      ? [measure()]
      : reports.map((report) => readFileSync(report, 'utf8')),
  );
  const current = packageCoverage(lines, trackedFiles(root), (file) =>
    readFileSync(resolve(root, file), 'utf8'),
  );
  const path = resolve(root, baselineFile);
  let baseline = parseBaseline(readFileSync(path, 'utf8'));
  if (update) {
    baseline = raisedBaseline(current, baseline);
    writeFileSync(path, JSON.stringify(baseline, undefined, 2) + '\n');
  }
  for (const [name, { percent }] of Object.entries(current))
    process.stdout.write(
      `${name.padEnd(26)} ${percent.toFixed(1).padStart(5)}%  recorded ${(baseline[name] ?? 0).toFixed(1)}%\n`,
    );
  const problems = [
    ...coverageProblems(current, baseline),
    ...loweredNumbers(baseline, mainBaseline(), current),
  ];
  if (problems.length > 0) {
    process.stderr.write(`\n${problems.join('\n')}\n`);
    process.exitCode = 1;
  }
}
