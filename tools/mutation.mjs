import { spawnSync } from 'node:child_process';
import {
  appendFileSync,
  globSync,
  readFileSync,
  rmSync,
  statSync,
} from 'node:fs';
import { resolve } from 'node:path';
import { record, root } from './workspace.mjs';

/**
 * The packages with mutation tests, and what each run leaves out.
 *
 * `skippedTests` are titles of tests that read texts at the size limits. With
 * them, the run of `packages/markdown` takes more than two hours.
 * @type {Record<string, { skippedFiles?: string[], skippedTests?: string[] }>}
 */
export const mutationPackages = {
  // A changed emoji expression in this file is not valid, so no test can load.
  core: { skippedFiles: ['src/workspaces/icon.ts'] },
  sync: {},
  markdown: {
    skippedFiles: ['src/limits.ts'],
    skippedTests: [
      'a document at the byte limit is accepted',
      'a part of many small blocks is read, because each block is within the limit',
      'a text of many literal links or many lines parses and renders',
      'deep HTML is refused with the nesting error, as the renderer refuses it',
      'each text costs reads in proportion to its size',
      'every entry point refuses a document above the byte limit',
      'every entry point refuses the nested HTML that the renderer refuses',
      'nested HTML is refused with the nesting error and never a stack error',
      'nesting is refused before the parser reads the line',
      'no inline block holds more marks than the part of the note around it',
      'the counts of the parts of a note give the answer of the reading of its lines',
      'the literal links of a text are the links of the GFM step',
      'the parse and the render of every shape of note grow with its size, or a count refuses it',
      'the parse of the blocks finds exactly the inline blocks of the full parse',
      'the table cells of a note at the limit are read and one above is refused',
    ],
  },
};

/**
 * The files that one part of a package changes. The largest files alternate
 * between the parts, so the parts take about the same time.
 * @param {{ file: string, size: number }[]} files
 * @param {string} part Index and count, for example 1/2.
 * @returns {string[]}
 */
export function filesOfPart(files, part) {
  const [, index, count] = /^([1-9])\/([1-9])$/.exec(part) ?? [];
  if (index === undefined || Number(index) > Number(count))
    throw new Error('Give a part as index/count with index within count.');
  return files
    .toSorted((left, right) => right.size - left.size)
    .filter((_, place) => place % Number(count) === Number(index) - 1)
    .map(({ file }) => file);
}

/**
 * @typedef {{ found: number, missed: number }} Score Found and missed mutants.
 */

/** @param {Score} score */
const percent = ({ found, missed }) =>
  found + missed === 0
    ? 'none'
    : `${((found / (found + missed)) * 100).toFixed(1)}%`;

/**
 * @param {unknown} report The JSON report of Stryker.
 * @returns {{ file: string, score: Score }[]} The most missed mutants first.
 */
export function fileScores(report) {
  return Object.entries(record(record(report).files))
    .map(([file, value]) => {
      const { mutants } = record(value);
      const states = Array.isArray(mutants)
        ? mutants.map((mutant) => record(mutant).status)
        : [];
      /** @param {string[]} names */
      const count = (...names) =>
        states.filter((state) => names.includes(String(state))).length;
      return {
        file,
        score: {
          found: count('Killed', 'Timeout'),
          missed: count('Survived', 'NoCoverage'),
        },
      };
    })
    .sort((left, right) => right.score.missed - left.score.missed);
}

/**
 * The score of one package as Markdown for the job summary.
 * @param {string} name
 * @param {string} part
 * @param {unknown} report
 */
export function mutationSummary(name, part, report) {
  const files = fileScores(report);
  const total = files.reduce(
    (sum, { score }) => ({
      found: sum.found + score.found,
      missed: sum.missed + score.missed,
    }),
    { found: 0, missed: 0 },
  );
  const { skippedFiles = [], skippedTests = [] } = mutationPackages[name] ?? {};
  return [
    `## packages/${name}${part === '1/1' ? '' : `, part ${part}`}: ${percent(total)}`,
    '',
    `The tests found ${total.found} of ${total.found + total.missed} changes to the code.`,
    ...(skippedFiles.length > 0
      ? [`Not changed: ${skippedFiles.join(', ')}.`]
      : []),
    ...(skippedTests.length > 0
      ? [`Not run: ${skippedTests.length} slow tests of the size limits.`]
      : []),
    '',
    '| File | Score | Missed |',
    '| --- | ---: | ---: |',
    ...files
      .filter(({ score }) => score.missed > 0)
      .slice(0, 15)
      .map(
        ({ file, score }) =>
          `| ${file} | ${percent(score)} | ${score.missed} |`,
      ),
    '',
  ].join('\n');
}

if (import.meta.main) {
  const [name = '', part = '1/1', ...rest] = process.argv.slice(2);
  if (!(name in mutationPackages) || rest.length > 0) {
    process.stderr.write(
      `Usage: node tools/mutation.mjs <${Object.keys(mutationPackages).join('|')}> [part/count]\n`,
    );
    process.exit(2);
  }
  const directory = resolve(root, 'packages', name);
  const files = globSync('src/**/*.ts', { cwd: directory })
    .filter(
      (file) =>
        !file.endsWith('.test.ts') &&
        !mutationPackages[name]?.skippedFiles?.includes(file),
    )
    .map((file) => ({ file, size: statSync(resolve(directory, file)).size }));
  const reportFile = resolve(
    root,
    `.tooling/mutation/${name}-${part.replace('/', '-of-')}.json`,
  );
  rmSync(reportFile, { force: true });
  const run = spawnSync(
    resolve(root, 'node_modules/.bin/stryker'),
    [
      'run',
      '../../tools/mutation.config.mjs',
      '--mutate',
      filesOfPart(files, part).join(','),
    ],
    {
      cwd: directory,
      stdio: 'inherit',
      env: { ...process.env, MUTATION_REPORT: reportFile },
    },
  );
  if (run.status !== 0) process.exit(run.status ?? 1);
  const summary = mutationSummary(
    name,
    part,
    JSON.parse(readFileSync(reportFile, 'utf8')),
  );
  process.stdout.write(`\n${summary}`);
  if (process.env.GITHUB_STEP_SUMMARY)
    appendFileSync(process.env.GITHUB_STEP_SUMMARY, summary);
}
